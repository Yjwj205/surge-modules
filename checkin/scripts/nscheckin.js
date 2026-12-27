/* surge-adapter: 模块参数默认哨兵 none 视为空值 */
try {
  if (typeof $argument === "string" && $argument.indexOf("=none") !== -1) {
    $argument = $argument.replace(/(^|&)([^=&]+)=none(?=&|$)/g, "$1$2=");
  }
} catch (e) {}
// ================= 全局参数解析区 =================
let checkinCookie = "";
let enableCapture = true; // 默认开启抓取
let useRandomReward = false; // 默认关闭随机鸡腿
// Surge 的 auto-dismiss 是布尔开关（官方固定约 10 秒后消失，不支持自定义秒数）
// true = 通知自动消失；false = 常驻通知中心。需要 Surge iOS 5.11.0+ / Mac 5.7.0+
let autoDismiss = false;
// 请求节点：模块参数 requestNode，填 Surge 里已有的策略组/策略名（如 自建合集 / DIRECT）
// 留空或 none 则跟随规则；Surge 下映射为 $httpClient 的 policy，Loon 下为 node
let requestNode = "";
// Surge 信息面板（[Panel] + script-name）触发时，把最后一条通知同时画到卡片上
const isPanel = typeof $input !== "undefined" && $input && $input.purpose === "panel";
let panelState = null;
const PANEL_TITLE = "⛩️ NodeSeek 签到";
const PANEL_ICON = "checkmark.seal.fill";
const PANEL_COLOR = "#34D399";
const COOKIE_CACHE_KEY = "NS_LOON_COOKIE";
const COOKIE_EXPIRY_KEY = "NS_LOON_COOKIE_EXPIRY";
// HTTP 层参数：Surge 的 $httpClient 默认超时很短（手册写 5s，实测约 10s），
// 而 NodeSeek 在 0 点签到高峰偶尔「服务端已处理、响应迟迟不回」，会在本地报
// HTTP request timeout 但实际已签到成功。这里显式放宽超时并做少量重试。
// 签到接口是幂等的：重复签到只会返回「今天已完成签到」，重试不会出问题。
const HTTP_TIMEOUT = 20;      // 单次请求超时（秒）
const RETRY_MAX = 2;          // 失败后额外重试次数
const RETRY_GAP_MS = 3000;    // 重试间隔（毫秒）
// 总耗时：脚本启动 → 发通知/画面板，慢在网络还是脚本本身一眼能看出来
const T0 = Date.now();
let showTiming = false;

// 精准解析 Loon 传入的 $argument 变量
if (typeof $argument !== "undefined" && $argument) {
    try {
        // Surge 的 $argument 是 "k=v&k2=v2" 字符串，Loon 老语法是 JSON，两种都兼容
        const parseArg = (raw) => {
            try { return JSON.parse(raw); } catch (e) {}
            const o = {};
            String(raw).split("&").forEach((p) => {
                const i = p.indexOf("=");
                if (i > 0) {
                    try { o[decodeURIComponent(p.slice(0, i))] = decodeURIComponent(p.slice(i + 1)); }
                    catch (e) { o[p.slice(0, i)] = p.slice(i + 1); }
                }
            });
            Object.keys(o).forEach((k) => { if (o[k] === "none" || o[k] === "undefined") o[k] = ""; });
            return o;
        };
        const arg = typeof $argument === "string" ? parseArg($argument) : $argument;

        checkinCookie = arg.NS_COOKIE || arg.cookie || "";
        const captureVal = arg.ENABLE_CAPTURE !== undefined ? arg.ENABLE_CAPTURE : arg.capture;
        if (captureVal !== undefined) {
            enableCapture = (captureVal === true || ["true", "1", "on"].includes(String(captureVal).toLowerCase()));
        }

        const randomVal = arg.RANDOM_REWARD !== undefined ? arg.RANDOM_REWARD : arg.random;
        if (randomVal !== undefined) {
            useRandomReward = (randomVal === true || ["true", "1", "on"].includes(String(randomVal).toLowerCase()));
        }

        // 请求节点：兼容 requestNode / policy / node 三种写法
        const nodeVal = arg.requestNode !== undefined ? arg.requestNode
            : (arg.policy !== undefined ? arg.policy : arg.node);
        if (nodeVal !== undefined && nodeVal !== null) {
            requestNode = String(nodeVal).trim();
            const lc = requestNode.toLowerCase();
            if (lc === "none" || lc === "undefined" || lc === "false") requestNode = "";
        }

        const dismissVal = arg.autoDismiss;
        if (dismissVal !== undefined && dismissVal !== "") {
            const v = String(dismissVal).trim().toLowerCase();
            autoDismiss = !(v === "false" || v === "0" || v === "off");
        }
    } catch (e) {
    }
}
// 运行时抓取开关：供 Scripting 小组件覆盖模块参数 ENABLE_CAPTURE
// on / off；未设置或其它值则跟随模块参数
try {
    const captureSwitch = String($persistentStore.read("ns_capture_switch") || "").trim().toLowerCase();
    if (captureSwitch === "on" || captureSwitch === "true" || captureSwitch === "1") {
        enableCapture = true;
    } else if (captureSwitch === "off" || captureSwitch === "false" || captureSwitch === "0") {
        enableCapture = false;
    }
} catch (e) {}

// ===============================================

// 通知统一入口：Surge 下附带 auto-dismiss，到点自动从通知中心消失
function postNotify(title, subtitle, body) {
    const text = String(body === undefined || body === null ? "" : body);
    let noteTitle = title;
    let panelTitle = PANEL_TITLE;
    // 签到流程才带耗时；抓 Cookie 是瞬时动作，不显示
    if (showTiming) {
        const ms = Date.now() - T0;
        noteTitle = `${title} · ${ms} ms`;
        panelTitle = `${PANEL_TITLE} · ${ms} ms`;
        console.log(`[NS签到] ⏱ 耗时 ${ms} ms`);
    }
    try {
        if (typeof $environment !== "undefined" && $environment["surge-version"] && autoDismiss) {
            $notification.post(noteTitle, subtitle, text, { "auto-dismiss": true });
        } else {
            $notification.post(noteTitle, subtitle, text);
        }
    } catch (e) {
        console.log("[NS签到] 通知发送失败：" + e);
    }

    // 面板模式：只传 icon / icon-color（不传 style，否则会用 style 的内置图标）
    if (isPanel) {
        let color = PANEL_COLOR;
        if (/⚠️|🟡/.test(subtitle)) color = "#FBBF24";
        else if (/❌|🔴|失败/.test(subtitle)) color = "#FF6B6B";
        panelState = {
            title: panelTitle,
            content: (subtitle ? subtitle + "\n" : "") + text,
            icon: PANEL_ICON,
            "icon-color": color
        };
    }
}

const isGetHeader = typeof $request !== "undefined";

// 核心执行入口 (异步闭包)
(async () => {
    if (isGetHeader) {
        handleCaptureCookie();
    } else {
        await handleCheckin();
    }
})().finally(() => {
    $done(isPanel && panelState ? panelState : {});
});

/**
 * ============================================
 * 1. 抓取与持久化请求头模块
 * ============================================
 */
function handleCaptureCookie() {
    // 检查抓取开关
    if (!enableCapture) {
        console.log("[NS签到] 抓取开关已关闭，跳过抓取流程。");
        return;
    }

    const allHeaders = $request.headers || {};
    // 忽略大小写取 Header
    const getHeader = (name) => allHeaders[name] ?? allHeaders[name.toLowerCase()] ?? allHeaders[name.toUpperCase()];

    const cookie = getHeader("Cookie") || getHeader("cookie");


    if (!cookie) {
        console.log("[NS签到] ⚠️ 提取 Cookie 为空，原始全量Header为: " + JSON.stringify(allHeaders));
        postNotify("NS Cookie 获取失败", "", "未能从请求中找到 Cookie，请检查抓包逻辑重新访问个人页面尝试。");
    } else {
        // 利用 Loon 的 persistentStore 持久化保存
        const success = $persistentStore.write(cookie, COOKIE_CACHE_KEY);

        // 尝试从 Cookie 中提取 smac 并计算过期时间 (smac 包含登录时间戳，30天后过期)
        let expiryDateStr = "未知";
        try {
            const smacMatch = cookie.match(/smac\s*=\s*(\d+)-/);
            if (smacMatch && smacMatch[1]) {
                const loginTimestamp = parseInt(smacMatch[1]) * 1000;
                const expiryTimestamp = loginTimestamp + 2592000000;
                $persistentStore.write(String(expiryTimestamp), COOKIE_EXPIRY_KEY);
                expiryDateStr = formatDate(new Date(expiryTimestamp));
                console.log(`[NS签到] ✨ 自动计算并缓存 Session 过期时间: ${expiryDateStr}`);
            } else {
                console.log("[NS签到] ⚠️ 未能在抓取的 Cookie 中找到形如 smac=177xxxx-xxx 的字段，无法预估过期时间。");
            }
        } catch (e) {
            console.log(`[NS签到] ⚠️ 计算过期时间出错: ${e.message}`);
        }

        if (success) {
            console.log("[NS签到] ✨ 成功保存 Cookie: " + cookie.substring(0, 30) + "...");
            postNotify("NS Cookie 获取成功", "", `Cookie 已保存。\nSession 预计过期时间：${expiryDateStr}\n请前往插件关闭【抓取开关】。`);
        } else {
            console.log("[NS签到] ❌ 保存 Cookie 失败");
            postNotify("NS Cookie 保存失败", "", "写入存储失败，请检查 Loon 的存储权限。");
        }
    }
}


/**
 * ============================================
 * 2. 核心签到逻辑
 * ============================================
 */
async function handleCheckin() {
    // ---- Cookie 过期检测 ----
    await checkCookieExpiry();

    // 优先级: 插件传参 > PersistentStore 持久化存储
    let finalCookie = checkinCookie || $persistentStore.read(COOKIE_CACHE_KEY);

    if (!finalCookie) {
        const msg = "📉 未检测到脚本的 Cookie 参数 或 持久化Cookie，请打开 Cookie 抓去开关前往 NodeSeek 登录一次。";
        console.log("[NS签到] " + msg);
        postNotify("NS签到结果", "❌ 无法签到", msg);
        return;
    }

    // 从这里开始的结果通知都带「⏱ 耗时」（抓 Cookie 的提示不带）
    showTiming = true;

    const url = `https://www.nodeseek.com/api/attendance?random=${useRandomReward}`;

    if (requestNode) {
        console.log(`[NS签到] 📌 请求固定策略：${requestNode}`);
    }

    const headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
        "Origin": "https://www.nodeseek.com",
        "Referer": "https://www.nodeseek.com/board",
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "Content-Length": "0",
        "Content-Type": "application/json",
        "Cookie": finalCookie
    };

    const requestOpts = {
        url: url,
        method: "POST",
        headers: headers,
        body: "",
        timeout: HTTP_TIMEOUT
    };

    let lastError = null;
    for (let attempt = 0; attempt <= RETRY_MAX; attempt++) {
        if (attempt > 0) {
            const gapSec = RETRY_GAP_MS / 1000;
            console.log(`[NS签到] 🔁 ${gapSec}s 后第 ${attempt} 次重试...`);
            await sleep(RETRY_GAP_MS);
        }
        try {
            const resp = await fetchPromise(requestOpts);
            await processResponse(resp);
            return;
        } catch (error) {
            lastError = error;
            const errStr = error?.error || error?.message || String(error);
            console.log(`[NS签到] 第 ${attempt + 1}/${RETRY_MAX + 1} 次请求失败: ${errStr}`);
        }
    }

    const errStr = lastError?.error || lastError?.message || String(lastError);
    console.log(`[NS签到] 网络请求出现异常: ${errStr}`);
    postNotify("NS签到结果", "⚠️ 网络请求异常", errStr);
}

/**
 * ============================================
 * 3. 响应解析模型
 * ============================================
 */
async function processResponse(resp) {
    const status = resp.status;
    const body = resp.body || "";
    let msg = "";

    try {
        const obj = JSON.parse(body);
        msg = obj?.message ? String(obj.message) : "";
        console.log(`[NS签到] JSON返回报文解析 message: ${msg || "无"}`);
    } catch (e) {
        console.log(`[NS签到] 响应体非JSON格式或无法解析: ${body.substring(0, 150)}...`);
    }

    const content = msg || body.substring(0, 150) || "服务端未返回任何有效内容";

    // NodeSeek 对重复签到返回 500 + 「今天已完成签到，请勿重复操作」，按成功处理
    if (/已完成签到|已经签到|已签到|重复操作|请勿重复/.test(content)) {
        console.log(`[NS签到] ✅ 今日已签到: ${content}`);
        postNotify("NS活动签到", "✅ 今日已签到", content);
        return;
    }

    if (status >= 200 && status < 300) {
        const notifyStr = msg || "您已签到成功或已经签过到了";
        console.log(`[NS签到] ✅ 签到响应成功: ${notifyStr}`);
        postNotify("NS活动签到", "✅ 签到成功", notifyStr);
    } else if (status === 403) {
        const notifyStr = `遭受 Cloudflare 或 系统风控，请稍后重试\n拦截详情：${content}`;
        console.log(`[NS签到] ⚠️ 403风控拦截: ${notifyStr}`);
        postNotify("NS活动签到", "⚠️ 403 风控拦截", notifyStr);

    } else if (status === 500) {
        const notifyStr = `服务器发生内部报错(500)\n内容：${content}`;
        console.log(`[NS签到] ❌ 500错误: ${notifyStr}`);
        postNotify("NS活动签到", "❌ 服务器内部错误", notifyStr);

    } else {
        const notifyStr = `请求返回了异常状态码: ${status}\n内容：${content}`;
        console.log(`[NS签到] ❓ 未知异常: ${notifyStr}`);
        postNotify("NS活动签到", `❓ 未知请求异常 (${status})`, notifyStr);
    }
}

/**
 * ============================================
 * 4. 辅助函数区
 * ============================================
 */
function fetchPromise(request) {
    return new Promise((resolve, reject) => {
        const method = (request.method || "GET").toUpperCase();

        const options = {
            url: request.url,
            headers: request.headers || {}
        };

        // 把签到请求固定到指定策略 / 策略组；留空则跟随规则
        if (requestNode) {
            const onSurge = typeof $environment !== "undefined" && $environment && !!$environment["surge-version"];
            if (onSurge) options.policy = requestNode;
            else options.node = requestNode;
        }

        if (request.timeout) {
            options.timeout = request.timeout;
        }

        if (request.body !== undefined && request.body !== null) {
            options.body = request.body;
        }

        const callback = (error, response, data) => {
            if (error) {
                // 如果包含网络层断联或超时
                reject(error);
            } else {
                resolve({
                    status: response.status || response.statusCode,
                    body: data,
                    headers: response.headers
                });
            }
        };

        if (method === "POST") {
            $httpClient.post(options, callback);
        } else {
            $httpClient.get(options, callback);
        }
    });
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeHtml(unsafe) {
    if (typeof unsafe !== 'string') return unsafe;
    return unsafe.replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

/**
 * 格式化日期为 YYYY-MM-DD HH:mm
 */
function formatDate(date) {
    const y = date.getFullYear();
    const M = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const h = String(date.getHours()).padStart(2, '0');
    const m = String(date.getMinutes()).padStart(2, '0');
    return `${y}-${M}-${d} ${h}:${m}`;
}

/**
 * 检查 Cookie 过期时间，不足48小时或已过期则推送提醒
 */
async function checkCookieExpiry() {
    const cachedExpiry = $persistentStore.read(COOKIE_EXPIRY_KEY);
    if (!cachedExpiry) {
        console.log("[NS签到] 未检测到缓存的 Cookie 过期时间，跳过过期检测。");
        return;
    }

    const expiryMs = parseInt(cachedExpiry);
    if (isNaN(expiryMs)) return;

    const now = Date.now();
    const remainMs = expiryMs - now;
    const remainHours = remainMs / (1000 * 60 * 60);
    const expiryDateStr = formatDate(new Date(expiryMs));

    if (remainMs <= 0) {
        const warnMsg = `Session Cookie 已于 ${expiryDateStr} 过期，签到可能失败！请重新登录 NodeSeek 并抓取 Cookie。`;
        console.log(`[NS签到] 🔴 ${warnMsg}`);
        postNotify("NS签到警告", "🔴 Cookie 已过期", warnMsg);
    } else if (remainHours < 48) {
        const hours = Math.floor(remainHours);
        const warnMsg = `Session Cookie 将在约 ${hours} 小时后过期（${expiryDateStr}），请尽快重新登录 NodeSeek 刷新 Cookie！`;
        console.log(`[NS签到] 🟡 ${warnMsg}`);
        postNotify("NS签到警告", "🟡 Cookie 即将过期", warnMsg);
    } else {
        const days = Math.floor(remainHours / 24);
        console.log(`[NS签到] ✅ Cookie 过期检测正常，剩余约 ${days} 天 (${expiryDateStr} 过期)`);
    }
}
