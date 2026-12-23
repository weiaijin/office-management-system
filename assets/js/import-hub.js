/**
 * ===================================================================
 * import-hub.js  顶栏「数据导入」弹窗的数据集扩展
 * ===================================================================
 * 一个入口列全本系统能导入的数据集：
 *   ① 学生名册 / 教职工名册 / 班主任管理 / 课程表：弹窗内直接选文件，
 *      解析后先弹「导入预览」（待新增 / 重复跳过 / 需修正的行），
 *      点「确定导入」才写库，点「取消」什么都不动（见 quick-import.js）。
 *   ② 其余数据集（学杂费、伙食费、台账、宿舍、德育、考勤…）的解析与核算规则
 *      写在各自页面里，这里给出一致的入口与说明：点「打开该页」直接定位到
 *      该页的「导入Excel」按钮，页面里同样先弹预览、确认后才写入。
 * ===================================================================
 */
(function (g) {
    'use strict';
    var SJ = g.SJ;
    if (!SJ || !SJ.onReady) return;

    var DATA = [
        { key: "attendance", label: "教师考勤", icon: "🕘", unit: "条", page: "teacher-attendance.html", pageLabel: "教师考勤", imp: "#ta-btn-import", rule: "按姓名或工号匹配教职工，按工作表/文件名归属月份", keys: ["TEACHER_ATTENDANCE"] },
        { key: "officeLedger", label: "办公室台账", icon: "📦", unit: "条", page: "office-ledger.html", pageLabel: "办公室台账管理", imp: "#al-btn-import", rule: "编号或名称相同则更新，没有的自动新增", keys: ["OFFICE_ASSETS_V1"] },
        { key: "schoolDocs", label: "学校档案", icon: "🗂️", unit: "份", page: "school-docs.html", pageLabel: "学校档案", imp: "#sd-btn-import", rule: "档案条目与附件一并导入", keys: ["SCHOOL_DOCS_V1"] }
    ];

    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function sameTerm(v, term) {
        try { return !v || SJ.Utils.sameTerm(v, term); } catch (e) { return !v || v === term; }
    }

    /* 读一个数据键：兼容「数组」与「{学期: [记录]}」两种存法（台账、档案是后者） */
    function storeOf(key) {
        try {
            var v = SJ.Store.getJSON(key);
            if (v !== null && v !== undefined) return v;
        } catch (e) { }
        try { return SJ.Dao.list(key); } catch (e) { return null; }
    }

    function countOf(d) {
        try {
            if (typeof d.count === 'function') return d.count() || 0;
            var term = SJ.Utils.getCurrentTerm(), n = 0;
            (d.keys || []).forEach(function (k) {
                var v = storeOf(SJ.KEYS[k] || k);
                if (Array.isArray(v)) {
                    n += v.filter(function (r) { return sameTerm(r && r.term, term); }).length;
                } else if (v && typeof v === 'object') {
                    Object.keys(v).forEach(function (tk) {
                        if (sameTerm(tk, term)) n += Array.isArray(v[tk]) ? v[tk].length : 0;
                    });
                }
            });
            return n;
        } catch (e) { return 0; }
    }

    /* 清除当前学期：数组按记录的 term 过滤；{学期:[记录]} 直接删掉该学期键 */
    function clearOf(d) {
        if (typeof d.clear === 'function') return d.clear() || 0;
        var term = SJ.Utils.getCurrentTerm(), removed = 0;
        (d.keys || []).forEach(function (k) {
            var key = SJ.KEYS[k] || k;
            var v = storeOf(key);
            if (Array.isArray(v)) {
                var remain = v.filter(function (r) { return !sameTerm(r && r.term, term); });
                if (remain.length !== v.length) {
                    removed += v.length - remain.length;
                    try { SJ.Dao.save(key, remain); } catch (e) { }
                }
            } else if (v && typeof v === 'object') {
                var next = {}, hit = false;
                Object.keys(v).forEach(function (tk) {
                    if (sameTerm(tk, term)) { hit = true; removed += Array.isArray(v[tk]) ? v[tk].length : 0; }
                    else next[tk] = v[tk];
                });
                if (hit) { try { SJ.Store.setJSON(key, next); } catch (e) { } }
            }
        });
        return removed;
    }

    function statusOf(d) {
        var n = countOf(d);
        return { n: n, text: n > 0 ? ('已导入 ' + n + ' ' + (d.unit || '条')) : '尚未导入' };
    }

    function rowHtml(d) {
        var st = statusOf(d);
        return '<div class="entry-import-item" data-xrow="' + d.key + '">' +
            '<div class="entry-import-icon">' + (d.icon || '📄') + '</div>' +
            '<div style="flex:1;min-width:0;">' +
            '<div class="entry-import-name">' + esc(d.label) + '</div>' +
            '<div class="entry-import-status' + (st.n ? ' done' : '') + '" data-xstatus="' + d.key + '">' + st.text + '</div>' +
            '</div>' +
            (st.n ? '<button type="button" class="btn btn-outline-danger btn-sm entry-import-xclear" data-xkey="' + d.key + '">清除</button>' : '') +
            '<button type="button" class="btn btn-primary btn-sm entry-import-xgo" data-xkey="' + d.key + '">导入</button>' +
            '</div>';
    }

    function mount() {
        var body = document.querySelector('#entryImportModal .modal-body');
        if (!body || document.getElementById('entryImportExtra')) return;
        var box = document.createElement('div');
        box.id = 'entryImportExtra';
        box.innerHTML = DATA.map(rowHtml).join('');
        body.appendChild(box);
    }

    function refresh() {
        var el = document.getElementById('entryImportModal');
        if (!el || !el.classList.contains('show')) return;
        var box = document.getElementById('entryImportExtra');
        if (!box) { mount(); return; }
        DATA.forEach(function (d) {
            var $s = box.querySelector('[data-xstatus="' + d.key + '"]');
            if (!$s) return;
            var st = statusOf(d);
            $s.textContent = st.text;
            $s.classList.toggle('done', st.n > 0);
            var $c = box.querySelector('.entry-import-xclear[data-xkey="' + d.key + '"]');
            if ($c) $c.style.display = st.n > 0 ? '' : 'none';
        });
    }

    function openPage(d) {
        var url = d.page + (d.page.indexOf('?') >= 0 ? '&' : '?') + 'focusImport=1' +
            (d.imp ? '&imp=' + encodeURIComponent(d.imp) : '');
        location.href = url;
    }

    function ask(d) {
        var st = statusOf(d);
        var summary = '当前学期已有 <b>' + st.n + '</b> ' + (d.unit || '条') + '。<br>' +
            '点「打开该页」后选文件，页面会先显示预览，确认后才写入。';
        var done = function () { openPage(d); };
        if (SJ.Utils && typeof SJ.Utils.importConfirm === 'function') {
            SJ.Utils.importConfirm({ title: '导入 · ' + d.label, summary: summary, okText: '打开该页', onConfirm: done });
        } else if (SJ.Utils && SJ.Utils.confirm) {
            SJ.Utils.confirm(summary, done, null, '导入 · ' + d.label);
        } else {
            done();
        }
    }

    SJ.onReady(function () {
        mount();
        $(document)
            .off('click.entryImportX', '.entry-import-xgo')
            .on('click.entryImportX', '.entry-import-xgo', function () {
                var key = String($(this).data('xkey') || '');
                var d = DATA.filter(function (x) { return x.key === key; })[0];
                if (d) ask(d);
            })
            .off('click.entryImportXClear', '.entry-import-xclear')
            .on('click.entryImportXClear', '.entry-import-xclear', function () {
                var key = String($(this).data('xkey') || '');
                var d = DATA.filter(function (x) { return x.key === key; })[0];
                if (!d) return;
                if (SJ.AdminGuard && typeof SJ.AdminGuard.pass === 'function'
                    && !SJ.AdminGuard.pass('清除导入数据', this, 'click')) return;
                var n = countOf(d);
                if (!n) { SJ.Utils.alert('当前学期暂无可清除的' + d.label + '数据', 'info'); return; }
                var term = SJ.Utils.getCurrentTerm();
                SJ.Utils.confirm('确定清除当前学期（' + term + '）的 ' + n + ' ' + (d.unit || '条') + d.label + '数据吗？清除后不可恢复。', function () {
                    var removed = clearOf(d);
                    try {
                        if (typeof window.__sjReboot === 'function') window.__sjReboot();
                        else window.__sjEntryImportDirty = 1;
                    } catch (e) { }
                    refresh();
                    SJ.Utils.alert('已清除 ' + removed + ' ' + (d.unit || '条') + d.label + '数据', 'success');
                });
            });
        $('#entryImportModal').on('shown.bs.modal', function () { mount(); refresh(); if (!window.__sjEntryHubTimer) window.__sjEntryHubTimer = setInterval(refresh, 1200); });
        $('#entryImportModal').on('hidden.bs.modal', function () { if (window.__sjEntryHubTimer) { clearInterval(window.__sjEntryHubTimer); window.__sjEntryHubTimer = null; } });
    });

    SJ.ImportHub = { data: DATA, refresh: refresh, countOf: countOf, clearOf: clearOf };
})(window);
