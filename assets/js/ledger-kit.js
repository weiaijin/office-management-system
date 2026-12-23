/*!
 * ledger-kit.js —— 台账页公共逻辑（统一实现，避免多页面复制）
 * 由 SJ.LedgerKit.create(ctx) 创建：各台账页通过 ctx 注入自身的数据键、列宽配置与页面状态访问器。
 * 依赖：assets/js/common.js 提供的 SJ 命名空间。
 */
(function (global) {
    'use strict';

    function create(ctx) {
        'use strict';
        if (!ctx) ctx = {};

    function getFlows(it) { return (it && Array.isArray(it.flows)) ? it.flows : []; }

    function flowDirOf(f) {
            if (f && (f.dir === 1 || f.dir === -1)) return f.dir;
            return flowTypeDir(f && f.type);
        }

    function termStartMs() {
            var term = currentTermKey() || '';
            var y = parseInt(term, 10) || new Date().getFullYear();
            return term.indexOf('第二学期') >= 0 ? new Date(y + 1, 1, 26).getTime() : new Date(y, 7, 26).getTime();
        }

    function allTermFlows(itemId) {
            var raw = null;
            try { raw = JSON.parse(localStorage.getItem(ctx.STORE_KEY) || '{}'); } catch (e) { return []; }
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
            var out = [];
            Object.keys(raw).forEach(function (term) {
                var list = raw[term];
                if (!Array.isArray(list)) return;
                list.forEach(function (it) {
                    if (!it || it.id !== itemId) return;
                    getFlows(it).forEach(function (fl) { out.push({ term: term, flow: fl }); });
                });
            });
            return out;
        }

    function syncMasterFields(id, master) {
            if (!id || !master) return;
            var all = null;
            try { all = JSON.parse(localStorage.getItem(ctx.STORE_KEY) || '{}'); } catch (e) { return; }
            if (!all || typeof all !== 'object' || Array.isArray(all)) return;
            var cur = currentTermKey(), changed = false;
            Object.keys(all).forEach(function (t) {
                if (t === cur || !Array.isArray(all[t])) return;
                all[t].forEach(function (x) {
                    if (!x || x.id !== id) return;
                    Object.keys(master).forEach(function (k) {
                        if (k === 'id' || k === 'qty' || k === 'flows' || k === 'createdAt' || k === 'updatedAt' || k === 'purchaseDate') return;
                        if (master[k] !== undefined && x[k] !== master[k]) { x[k] = master[k]; changed = true; }
                    });
                });
            });
            if (changed) { try { localStorage.setItem(ctx.STORE_KEY, JSON.stringify(all)); } catch (e) {} }
        }

    function autoFitSelect(sel) {
            var $s = $(sel);
            if (!$s.length) return;
            var el = $s.get(0);
            var cs = window.getComputedStyle(el);
            var ctx = document.createElement('canvas').getContext('2d');
            ctx.font = cs.fontSize + ' ' + cs.fontFamily;
            var w = 0;
            $s.find('option').each(function () {
                w = Math.max(w, ctx.measureText($(this).text()).width);
            });
            var padL = parseFloat(cs.paddingLeft) || 0;
            var padR = parseFloat(cs.paddingRight) || 0;
            el.style.width = Math.ceil(w + padL + padR + 12) + 'px';
        }

    function flowTypeDir(name) {
            for (var i = 0; i < ctx.FLOW_TYPES.length; i++) { if (ctx.FLOW_TYPES[i].name === name) return ctx.FLOW_TYPES[i].dir; }
            // 兼容旧数据或其它台账的类型写法：不认识的类型按 0 处理会导致「登记后库存不变」
            if (/归还|入库|退回|采购|调入|盘盈/.test(name || '')) return 1;
            if (/出库|借出|发放|领用|损坏|报废|损耗|丢失|调出|盘亏/.test(name || '')) return -1;
            return 0;
        }

    function itemDateMs(it) {
            var v = it && (it.purchaseDate || it.createdAt || it.updatedAt);
            if (!v) return 0;
            var d = new Date(v);
            if (isNaN(d.getTime()) && typeof normDate === 'function') {
                var nd = normDate(v);
                if (nd && nd.val) d = new Date(nd.val.replace(/-/g, '/'));
            }
            if (isNaN(d.getTime())) d = new Date(String(v).replace(/[年月\/.]/g, '-').replace('日', ''));
            return isNaN(d.getTime()) ? 0 : d.getTime();
        }

    function monthEndMs(m) {
            var term = SJ.Utils.getCurrentTerm() || SJ.Utils.defaultTerm();
            var startYear = parseInt(term, 10) || new Date().getFullYear();
            var month = parseInt(m, 10);
            var year = (term.indexOf('第一学期') >= 0 && month >= 9) ? startYear : startYear + 1;
            return new Date(year, month, 1).getTime();
        }

    function stockOf(it, uptoMonth) {
            var s = Number(it && it.qty) || 0;
            var limit = uptoMonth ? monthEndMs(uptoMonth) : Infinity;
            getFlows(it).forEach(function (f) {
                var t = new Date(f.time).getTime();
                if (uptoMonth && t >= limit) return;
                s += flowDirOf(f) * (Number(f.qty) || 0);
            });
            return s;
        }

    function monthStartMs(m) {
            var term = SJ.Utils.getCurrentTerm() || SJ.Utils.defaultTerm();
            var startYear = parseInt(term, 10) || new Date().getFullYear();
            var month = parseInt(m, 10);
            var year = (term.indexOf('第一学期') >= 0 && month >= 9) ? startYear : startYear + 1;
            return new Date(year, month - 1, 1).getTime();
        }

    function flowMsOf(f, it) {
            var t = new Date(f && f.time).getTime();
            if (isNaN(t)) t = itemDateMs(it);
            return t;
        }

    function openQtyOf(it, m) {
            if (!m) {
                var ts0 = termStartMs(), q0 = Number(it && it.qty) || 0, base0 = 0;
                if (itemDateMs(it) < ts0) {
                    base0 = q0;
                    getFlows(it).forEach(function (f) {
                        if (flowMsOf(f, it) < ts0) base0 += flowDirOf(f) * (Number(f.qty) || 0);
                    });
                }
                return base0;
            }
            var st = monthStartMs(m);
            var s = itemDateMs(it) < st ? (Number(it && it.qty) || 0) : 0;
            getFlows(it).forEach(function (f) {
                if (flowMsOf(f, it) < st) s += flowDirOf(f) * (Number(f.qty) || 0);
            });
            return s;
        }

    function monthInQty(it, m) {
            if (!m) {
                var ts1 = termStartMs(), in0 = (itemDateMs(it) >= ts1) ? (Number(it && it.qty) || 0) : 0;
                getFlows(it).forEach(function (f) {
                    if (flowMsOf(f, it) >= ts1 && flowDirOf(f) > 0) in0 += Number(f.qty) || 0;
                });
                return in0;
            }
            var st = monthStartMs(m), en = monthEndMs(m), s = 0;
            var d = itemDateMs(it);
            if (d >= st && d < en) s += Number(it && it.qty) || 0;
            getFlows(it).forEach(function (f) {
                var t = flowMsOf(f, it);
                if (t >= st && t < en && flowDirOf(f) > 0) s += Number(f.qty) || 0;
            });
            return s;
        }

    function monthOutQty(it, m) {
            if (!m) {
                var ts2 = termStartMs(), out0 = 0;
                getFlows(it).forEach(function (f) {
                    if (flowMsOf(f, it) >= ts2 && flowDirOf(f) < 0) out0 += Number(f.qty) || 0;
                });
                return out0;
            }
            var st = monthStartMs(m), en = monthEndMs(m), s = 0;
            getFlows(it).forEach(function (f) {
                var t = flowMsOf(f, it);
                if (t >= st && t < en && flowDirOf(f) < 0) s += Number(f.qty) || 0;
            });
            return s;
        }

    function stockInView(it, m) {
            return openQtyOf(it, m) + monthInQty(it, m) - monthOutQty(it, m);
        }

    function pad2(n) { return n < 10 ? '0' + n : '' + n; }

    function fmtFlowTime(v) {
            if (!v) return '—';
            var s = String(v).trim().slice(0, 10).replace(/[\/.]/g, '-');
            if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
            var d = new Date(v);
            if (isNaN(d.getTime())) return SJ.Utils.escape(String(v));
            return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
        }

    function lastFlowTime(it, uptoMonth) {
            var a = getFlows(it);
            if (!a.length) return 0;
            var limit = uptoMonth ? monthEndMs(uptoMonth) : Infinity;
            var t = 0;
            a.forEach(function (f) {
                var v = new Date(f.time).getTime();
                if (isNaN(v) || (uptoMonth && v >= limit)) return;
                if (v > t) t = v;
            });
            return t;
        }

    function nowLocalValue() {
            var d = new Date();
            // 按月查看时：仅当所选月份属于当前学期才取该月（9~1月第一学期，3~7月第二学期），否则取今天
            if (ctx.viewMonth && getTermMonths().indexOf(ctx.viewMonth) >= 0 && (d.getMonth() + 1) !== ctx.viewMonth) {
                var term = SJ.Utils.getCurrentTerm() || SJ.Utils.defaultTerm();
                var sy = parseInt(term, 10) || d.getFullYear();
                // 9~12 月属学年起始年，1~7 月属次年
                d = new Date(ctx.viewMonth >= 9 ? sy : sy + 1, ctx.viewMonth - 1, 1);
            }
            return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
        }

    function findFlowItem() {
            var list = ctx.getData();
            return { list: list, item: list.find(function (x) { return x.id === ctx.flowItemId; }) };
        }

    function deleteFlow(fid) {
            var f = findFlowItem();
            if (!f.item) return;
            SJ.Utils.confirm('确定删除这笔出入库流水？删除后库存会自动恢复。', function () {
                f.item.flows = getFlows(f.item).filter(function (x) { return x.id !== fid; });
                setData(f.list);
                ctx.refreshView();
                ctx.renderFlowBody();
            });
        }

    function safeGet(key, def) {
            try {
                var raw = localStorage.getItem(key);
                if (!raw) return def;
                return JSON.parse(raw);
            } catch (e) { return def; }
        }

    function safeSet(key, val) {
            try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
        }

    function currentTermKey() {
            return SJ.Utils.getCurrentTerm() || '未设置学期';
        }

    function readAllTerms() {
            var raw = safeGet(ctx.STORE_KEY, null);
            if (Array.isArray(raw)) {
                var map = {};
                map[currentTermKey()] = raw;
                safeSet(ctx.STORE_KEY, map);
                return map;
            }
            return (raw && typeof raw === 'object') ? raw : {};
        }

    function sortByCategory(list) {
            var order = {};
            (typeof ctx.CATEGORIES !== 'undefined' ? ctx.CATEGORIES : []).forEach(function (c, i) { order[c] = i; });
            return (list || []).slice().sort(function (a, b) {
                var ca = String((a && a.category) || '').trim(), cb = String((b && b.category) || '').trim();
                if (!ca && cb) return 1;
                if (ca && !cb) return -1;
                var oa = order[ca] == null ? 999 : order[ca];
                var ob = order[cb] == null ? 999 : order[cb];
                if (oa !== ob) return oa - ob;
                if (ca !== cb) return ca.localeCompare(cb, 'zh-CN');
                return String((a && (a.code || a.name)) || '').localeCompare(String((b && (b.code || b.name)) || ''), 'zh-CN');
            });
        }

    function setData(list) {
            var all = readAllTerms();
            all[currentTermKey()] = list;
            safeSet(ctx.STORE_KEY, all);
        }

    function getTermMonths() {
            var term = SJ.Utils.getCurrentTerm() || SJ.Utils.defaultTerm();
            return term.indexOf('第一学期') >= 0 ? [9, 10, 11, 12, 1] : [3, 4, 5, 6, 7];
        }

    function dateInputVal(v) {
            if (!v) return '';
            var d = new Date(v);
            if (isNaN(d.getTime()) && typeof normDate === 'function') {
                var nd = normDate(v);
                if (nd && nd.val) d = new Date(nd.val.replace(/-/g, '/'));
            }
            if (isNaN(d.getTime())) d = new Date(String(v).replace(/[年月\/.]/g, '-').replace('日', ''));
            if (isNaN(d.getTime())) return '';
            var p = function (n) { return (n < 10 ? '0' : '') + n; };
            return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
        }

    function fmtMoney(v) {
            var n = Math.round((v || 0) * 100) / 100;
            return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }

    function cellW(f, text) {
            var s = String(text === null || text === undefined ? '' : text);
            var w = 24;
            for (var i = 0; i < s.length; i++) { w += s.charCodeAt(i) > 255 ? 13 : 7; }
            var mn = ctx.CELL_MIN[f] || 80, mx = ctx.CELL_MAX[f] || 260;
            return Math.max(mn, Math.min(mx, w));
        }

    function exportCols() {
            return ctx.EXPORT_COL_W.map(function (w) { return { wch: w }; });
        }

    function normDate(v) {
            if (v === undefined || v === null || v === '') return { val: '' };
            if (typeof v === 'number' && v > 20000 && v < 90000) {
                var d0 = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
                return { val: d0.getUTCFullYear() + '-' + ('0' + (d0.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d0.getUTCDate()).slice(-2) };
            }
            var raw = String(v).trim();
            // 全角数字与全角分隔符转半角
            var s = raw.replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 65248); })
                       .replace(/／/g, '/').replace(/．/g, '.').replace(/－/g, '-').replace(/／/g, '/');
            var y, m, d, mm;
            if ((mm = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) {
                // 20260905
                y = +mm[1]; m = +mm[2]; d = +mm[3];
            } else if ((mm = /^(\d{4})\s*[-\/.年]\s*(\d{1,2})\s*[-\/.月]\s*(\d{1,2})/.exec(s))) {
                // 2026-09-05 / 2026/9/5 / 2026.9.5 / 2026年9月5日 / 带时分
                y = +mm[1]; m = +mm[2]; d = +mm[3];
            } else if ((mm = /^(\d{4})\s*[-\/.年]\s*(\d{1,2})\s*月?$/.exec(s))) {
                // 2026-09 / 2026年9月（按当月 1 日）
                y = +mm[1]; m = +mm[2]; d = 1;
            } else if ((mm = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(s))) {
                // 9/5/2026（月/日/年）
                y = +mm[3]; m = +mm[1]; d = +mm[2];
            } else if (/^\d{5}$/.test(s)) {
                // 以文本形式保存的 Excel 日期序列号
                var dn = new Date(Date.UTC(1899, 11, 30) + parseInt(s, 10) * 86400000);
                return { val: dn.getUTCFullYear() + '-' + ('0' + (dn.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + dn.getUTCDate()).slice(-2) };
            }
            if (!y) return { error: true, text: raw };
            if (m < 1 || m > 12 || d < 1 || d > 31) return { error: true, text: raw };
            var chk = new Date(y, m - 1, d);
            if (chk.getFullYear() !== y || chk.getMonth() !== m - 1 || chk.getDate() !== d) return { error: true, text: raw };
            return { val: y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2) };
        }

    function parseNum(v, isMoney) {
            if (v === null || v === undefined || v === '') return null;
            if (typeof v === 'number') {
                if (isNaN(v)) return { error: true, text: String(v) };
                return Math.max(0, isMoney ? Math.round(v * 100) / 100 : Math.round(v));
            }
            var t = String(v).trim();
            if (!t) return null;
            var n = parseFloat(t.replace(/[^\d.-]/g, ''));
            if (isNaN(n)) return { error: true, text: t };
            return Math.max(0, isMoney ? Math.round(n * 100) / 100 : Math.round(n));
        }

    function num(key, label, isMoney) {
                    var p = parseNum(row[key], isMoney);
                    if (p === null) return;
                    if (p.error) { f.bad.push((name || code || '未命名行') + ' ' + label + '："' + p.text + '"'); return; }
                    f[key] = p; f.has = true;
                }

    function txt(key) {
                    var v = row[key];
                    if (v === undefined || v === null) return undefined;
                    var t = $.trim(String(v));
                    return t === '' ? undefined : t;
                }

        return {
            getFlows: getFlows,
            flowDirOf: flowDirOf,
            termStartMs: termStartMs,
            allTermFlows: allTermFlows,
            syncMasterFields: syncMasterFields,
            autoFitSelect: autoFitSelect,
            flowTypeDir: flowTypeDir,
            itemDateMs: itemDateMs,
            monthEndMs: monthEndMs,
            stockOf: stockOf,
            monthStartMs: monthStartMs,
            flowMsOf: flowMsOf,
            openQtyOf: openQtyOf,
            monthInQty: monthInQty,
            monthOutQty: monthOutQty,
            stockInView: stockInView,
            pad2: pad2,
            fmtFlowTime: fmtFlowTime,
            lastFlowTime: lastFlowTime,
            nowLocalValue: nowLocalValue,
            findFlowItem: findFlowItem,
            deleteFlow: deleteFlow,
            safeGet: safeGet,
            safeSet: safeSet,
            currentTermKey: currentTermKey,
            readAllTerms: readAllTerms,
            sortByCategory: sortByCategory,
            setData: setData,
            getTermMonths: getTermMonths,
            dateInputVal: dateInputVal,
            fmtMoney: fmtMoney,
            cellW: cellW,
            exportCols: exportCols,
            normDate: normDate,
            parseNum: parseNum,
            num: num,
            txt: txt
        };
    }

    global.SJ = global.SJ || {};
    global.SJ.LedgerKit = { create: create };
})(typeof window !== 'undefined' ? window : this);
