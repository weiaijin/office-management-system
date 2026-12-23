try {

/* 顶栏「数据导入」按钮打开导入弹窗；从弹窗导入时跳过确认框和完成提示 */
(function () {
    /* 导入完成后：若「数据导入」弹窗仍开着，就就地重绘当前模块，
       不再整页刷新——整页刷新会把导入弹窗一起关掉，用户得重新打开才能导入下一项。 */
    window.__sjEntryImportReload = function () {
        var el = document.getElementById('entryImportModal');
        var open = !!(el && el.classList.contains('show'));
        if (!open) { location.reload(); return; }
        var ev;
        try { ev = new HashChangeEvent('hashchange'); }
        catch (e) { ev = document.createEvent('Event'); ev.initEvent('hashchange', false, false); }
        window.dispatchEvent(ev);
    };

    if (typeof SJ === 'undefined' || !SJ.onReady) return;

    function showEntryImportModal() {
        var el = document.getElementById('entryImportModal');
        if (!el || typeof bootstrap === 'undefined' || !bootstrap.Modal) return;
        refreshEntryImportStatus();
        bootstrap.Modal.getOrCreateInstance(el).show();
    }

    function hideEntryImportModal() {
        var el = document.getElementById('entryImportModal');
        var m = el && typeof bootstrap !== 'undefined' && bootstrap.Modal.getInstance(el);
        if (m) m.hide();
    }

    var lastCounts = { student: null, teacher: null, headteacher: null };
    var flashUntil = {};
    var entryImportClickedAt = 0;
    // 从弹窗点了「导入」之后：弹窗锁定显示，只有用户自己点「确定 / 稍后导入 / ×」才关闭
    var importSticky = false;

    function setImportSticky(on) {
        importSticky = !!on;
        var el = document.getElementById('entryImportModal');
        if (!el) return;
        if (!on) return;
        // 切页会短暂移除遮罩，连续补两次，避免弹窗“裸奔”在半透明页面上
        setTimeout(ensureModalOverlay, 30);
        setTimeout(ensureModalOverlay, 260);
    }

    function setRowStatus(key, count, unit, label) {
        var $s = $('.entry-import-status[data-status="' + key + '"]');
        if (!$s.length) return;
        // 未导入数据时隐藏「清除」，避免误以为有数据可清
        var $clear = $s.closest('.entry-import-item').find('.entry-import-clear');
        if ($clear.length) $clear.toggle(count > 0);
        var prev = lastCounts[key];
        lastCounts[key] = count;
        if (prev !== null && prev !== count && count > 0) flashUntil[key] = Date.now() + 3000;
        if (count > 0) {
            var txt = (label || '已导入') + ' ' + count + ' ' + unit;
            if (flashUntil[key] && Date.now() < flashUntil[key]) txt += '（刚刚更新）';
            $s.addClass('done').text(txt);
        } else {
            $s.removeClass('done').text('尚未导入');
        }
    }

    function refreshEntryImportStatus() {
        try {
            if (!SJ.Dao || !SJ.Dao.listByTerm) return;
            var term = SJ.Utils.getCurrentTerm();
            var students = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, term) || [];
            var teachers = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, term) || [];
            var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term) || [];
            var headCount = classes.filter(function (c) { return c.headTeacher || c.headTeacherId; }).length;
            // 课程表：listByTerm 已按学期等价比较，这里不能再做一次严格全等过滤，
            // 否则旧写法（2026-2027第一学期）的记录会被滤掉，显示成「尚未导入」
            var courses = (SJ.Dao.listByTerm(SJ.KEYS.SCHEDULE_TIMETABLE, term) || []).length
                + (SJ.Dao.listByTerm(SJ.KEYS.COURSES, term) || []).filter(function (c) {
                    // 课程表页会留一条空占位行，没有教师/学科的空行不算已导入
                    return !!(c && (c.teacherId || c.teacherNo || c.teacherName || c.subjectName || c.subjectId));
                }).length;
            setRowStatus('course', courses, '条');
            setRowStatus('student', students.length, '人');
            setRowStatus('teacher', teachers.length, '人');
            setRowStatus('headteacher', headCount, '个班', '已设置');
        } catch (e) {}
    }


    function ensureModalOverlay() {
        var el = document.getElementById('entryImportModal');
        if (!el || !el.classList.contains('show')) return;
        if (document.querySelector('.modal-backdrop')) return;
        var inst = bootstrap.Modal.getInstance(el);
        if (inst) inst.dispose();
        bootstrap.Modal.getOrCreateInstance(el).show();
    }


    function bindCloseReload() {
        var el = document.getElementById('entryImportModal');
        if (!el || el.getAttribute('data-close-reload') === '1') return;
        el.setAttribute('data-close-reload', '1');
        el.addEventListener('hidden.bs.modal', function () {
            if (!window.__sjAfterImportCloseReload) return;
            window.__sjAfterImportCloseReload = false;
            location.reload();
        });
    }

    function refreshAfterClear() {
        refreshEntryImportStatus();
        /* 本系统是「每个菜单一个 html」的多文档结构，没有 hashchange 路由：
           window._mod 恒为空，原来那句「派发 hashchange」等于什么都没做，
           所以清完数据后页面上的数字不变，要切页才更新。
           现在优先调用当前页自己暴露的重绘入口（dashboard 里的 boot），
           没有入口就标记一下，弹窗关闭时整页刷新，保证页面和库里一致。 */
        if (typeof window.__sjReboot === 'function') {
            try { window.__sjReboot(); ensureModalOverlay(); return; } catch (e) { }
        }
        var key = location.hash.replace(/^#/, '');
        if (window._mod && typeof window._mod[key] === 'function') {
            var ev;
            try { ev = new HashChangeEvent('hashchange'); }
            catch (e2) {
                ev = document.createEvent('Event');
                ev.initEvent('hashchange', false, false);
            }
            window.dispatchEvent(ev);
            ensureModalOverlay();
            return;
        }
        window.__sjAfterImportCloseReload = true;
    }

    SJ.onReady(function () {
        bindCloseReload();
        // ===== 数据写入计数：任何 Dao.save 之后 __sjDataVer 都会 +1 =====
        // 导入完成后各模块自己只重绘了局部（有的模块甚至只改了内存数组），
        // 靠它来判断"数据变了"，直接把当前模块整页重挂一遍，避免要用户按 F5。
        try {
            if (SJ.Dao && typeof SJ.Dao.save === 'function' && !SJ.Dao.__sjVerPatched) {
                var _sjSave = SJ.Dao.save;
                SJ.Dao.save = function () {
                    var ret = _sjSave.apply(SJ.Dao, arguments);
                    try { window.__sjDataVer = (window.__sjDataVer || 0) + 1; } catch (e) {}
                    return ret;
                };
                SJ.Dao.__sjDataVerPatched = true;
            }
        } catch (e) {}
        var seenVer = null;
        var verTimer = null;

        // 锁定期间弹窗被意外关掉、遮罩被清掉 → 补回来；正常显示时只刷新导入数量
        setInterval(function () {
            var el = document.getElementById('entryImportModal');
            if (!el) return;
            if (importSticky && !el.classList.contains('show')) {
                try { bootstrap.Modal.getOrCreateInstance(el).show(); } catch (e) {}
                return;
            }
            if (!el.classList.contains('show')) { seenVer = null; return; }
            refreshEntryImportStatus();
            if (importSticky) ensureModalOverlay();

            // 弹窗开着时数据一变（导入写入完成）→ 稍等落盘后把当前模块整体重挂，
            // 这样表格、统计、下拉选项、其他页面的派生数据都跟着更新，不用再按 F5。
            var ver = (typeof window.__sjDataVer === 'number') ? window.__sjDataVer : 0;
            if (seenVer === null) { seenVer = ver; return; }
            if (ver !== seenVer) {
                seenVer = ver;
                if (verTimer) clearTimeout(verTimer);
                verTimer = setTimeout(function () {
                    verTimer = null;
                    try { window.__sjEntryImportReload(); } catch (e) {}
                }, 700);
            }
        }, 1000);

        // 兜底：身份验证框如果因为流程被打断而"挂着不收"，透明遮罩会把整页点击吃掉，
        // 表现就是"按钮点了没反应，要按 F5"。这里发现它已无待执行任务时自动收起。
        setInterval(function () {
            try {
                var w = document.getElementById('sj-admin-auth-wrap');
                if (!w || getComputedStyle(w).display === 'none') return;
                var g = SJ.AdminGuard;
                if (!g) return;
                // 【子系统补丁】主系统用 _authShowing/_authQueue，旧版用 _showing/_queue，两套都要认，
                // 否则正在等待输入的验证窗会被这里每 1.5 秒关一次。
                if (g._authShowing || g._showing) return;
                if ((g._authQueue && g._authQueue.length) || (g._queue && g._queue.length)) return;
                $('#sj-admin-auth-wrap').hide();
            } catch (e) {}
        }, 1500);

        // 用户自己的关闭动作（× / 稍后导入）先解锁，再交给 Bootstrap 关闭
        // 【子系统补丁】弹窗在 DOMContentLoaded 才注入，onReady 时还取不到元素，
        // 原来挂在 el 上的监听一个都没绑上 → 点「稍后导入」后又被兜底定时器弹回来。
        // 改成 document 上的事件委托，彻底不依赖弹窗是否已经注入。
        (function () {
            document.addEventListener('click', function (e) {
                if (e.target && e.target.closest && e.target.closest('#entryImportModal [data-bs-dismiss="modal"]')) setImportSticky(false);
            }, true);
            $(document).on('hide.bs.modal.entryImport', '#entryImportModal', function (e) {
                if (importSticky) {
                    if (e && e.preventDefault) e.preventDefault();
                    if (e && e.stopPropagation) e.stopPropagation();
                    ensureModalOverlay();
                    return;
                }
                // 本次导入过数据：关闭弹窗后先落盘再整页重载，让当前页看到新数据
                if (window.__sjEntryImportDirty) {
                    window.__sjEntryImportDirty = 0;
                    setTimeout(function () {
                        try {
                            if (SJ.Store && typeof SJ.Store.flush === 'function') {
                                SJ.Store.flush().then(function () { location.reload(); }, function () { location.reload(); });
                                return;
                            }
                        } catch (x) { }
                        location.reload();
                    }, 250);
                }
            });
            // 点遮罩 / 按 ESC 也是「用户想关掉」：捕获阶段先解锁，避免出现“点了没反应、像卡死”
            document.addEventListener('click', function (e) {
                if (!importSticky) return;
                if (e.target && e.target.classList && e.target.classList.contains('modal-backdrop')) setImportSticky(false);
            }, true);
            document.addEventListener('keydown', function (e) {
                if (!importSticky) return;
                if (e.key === 'Escape' || e.keyCode === 27) setImportSticky(false);
            }, true);
        })();

        $(document)
            // 顶栏「数据导入」按钮：打开导入弹窗
            .off('click.entryImportOpen', '#btn-entry-import')
            .on('click.entryImportOpen', '#btn-entry-import', function () {
                showEntryImportModal();
                refreshEntryImportStatus();
            })
            .off('click.entryImportOk', '#entryImportOk')
            .on('click.entryImportOk', '#entryImportOk', function () {
                setImportSticky(false);
                hideEntryImportModal();
            })
            .off('click.entryImportGo', '.entry-import-go')
            .on('click.entryImportGo', '.entry-import-go', function () {
                var hash = $(this).data('hash');
                var btn = $(this).data('btn');
                if (!hash || !btn) return;
                setImportSticky(true);
                entryImportClickedAt = Date.now();
                window.__sjAutoImportConfirm = Date.now();
                window.__sjSilentImportResult = Date.now();

                // 【子系统补丁】拆成多页后没法再借着 hash 去点别的页面的按钮，
                // 改为在当前页直接弹文件选择框，解析后写库（SJ.QuickImport），全程不跳页。
                var SJ_ENTRY_KIND = {
                    '#rosterStudent': 'student',
                    '#rosterTeacher': 'teacher',
                    '#headteacher': 'headteacher',
                    '#scheduleView': 'course'
                };
                var sjKind = SJ_ENTRY_KIND[String(hash)];
                if (!sjKind) return;
                if (window.SJ && SJ.QuickImport && typeof SJ.QuickImport.pick === 'function') {
                    SJ.QuickImport.pick(sjKind, function () {
                        try { refreshEntryImportStatus(); } catch (e) { }
                        window.__sjEntryImportDirty = 1;
                    });
                } else {
                    // 兜底：当前页缺 Excel 组件（理论上不会走到），退回「跳到模块页」
                    var SJ_ENTRY_PAGES = {
                        '#rosterStudent': 'roster.html?type=student&focusImport=1',
                        '#rosterTeacher': 'roster.html?type=teacher&focusImport=1',
                        '#headteacher': 'head-teacher-management.html?focusImport=1',
                        '#scheduleView': 'course-management.html?focusImport=1'
                    };
                    var sjDest = SJ_ENTRY_PAGES[String(hash)];
                    if (sjDest) { location.href = sjDest; }
                }
            })
            // 在入口弹窗发起导入并选好文件后：跳过系统「确认导入」弹窗直接导入，弹窗保持打开以显示导入数量
            .off('click.entryImportClear', '.entry-import-clear')
            .on('click.entryImportClear', '.entry-import-clear', function () {
                // 清除导入数据属于敏感操作：先校验当前账号密码（本次会话验证一次即可）
                if (!SJ.AdminGuard.pass('清除导入数据', this, 'click')) return;
                var key = String($(this).data('clear') || '');
                var term = SJ.Utils.getCurrentTerm();
                var labelMap = { student: '学生名册', teacher: '教职工名册', headteacher: '班主任' };
                // 学期写法可能不一致（旧数据「2026-2027第一学期」vs 当前「2026-2027学年第一学期」），
                // 与读取口径保持一致：等价写法算同一学期，未标学期的旧记录也算当前学期。
                // 否则会出现「页面明明有数据，清除却提示暂无可清除」。
                function isCurTerm(v) { return !v || SJ.Utils.sameTerm(v, term); }
                try {
                    if (key === 'student' || key === 'teacher') {
                        var daoKey = key === 'student' ? SJ.KEYS.STUDENTS : SJ.KEYS.TEACHERS;
                        var all = SJ.Dao.list(daoKey) || [];
                        var remain = all.filter(function (x) { return !isCurTerm(x && x.term); });
                        var removed = all.length - remain.length;
                        if (!removed) { SJ.Utils.alert('当前学期暂无可清除的' + labelMap[key] + '数据', 'info'); return; }
                        SJ.Utils.confirm('确定清除当前学期（' + term + '）的 ' + removed + ' 条' + labelMap[key] + '数据吗？清除后不可恢复。', function () {
                            SJ.Dao.save(daoKey, remain);
                            refreshAfterClear();
                            SJ.Utils.alert('已清除 ' + removed + ' 条' + labelMap[key] + '数据', 'success');
                        });
                    } else if (key === 'headteacher') {
                        var allCls = SJ.Dao.list(SJ.KEYS.CLASSES) || [];
                        var assigned = allCls.filter(function (c) { return isCurTerm(c.term) && (c.headTeacher || c.headTeacherId); }).length;
                        if (!assigned) { SJ.Utils.alert('当前学期尚未设置班主任，无需清除', 'info'); return; }
                        SJ.Utils.confirm('确定清除当前学期（' + term + '）' + assigned + ' 个班级的班主任数据吗？清除后不可恢复。', function () {
                            allCls.forEach(function (c) { if (isCurTerm(c.term)) { c.headTeacher = ''; c.headTeacherId = ''; } });
                            SJ.Dao.save(SJ.KEYS.CLASSES, allCls);
                            refreshAfterClear();
                            SJ.Utils.alert('已清除班主任数据', 'success');
                        });
                    } else if (key === 'course') {
                        // 【子系统补丁】「课程表」页导入写的是 COURSES（教师授课课程），旧课表在 SCHEDULE_TIMETABLE，
                        // 两处都要算、都要清，否则会出现「有数据却说没有可清除」
                        var allTT = SJ.Dao.list(SJ.KEYS.SCHEDULE_TIMETABLE) || [];
                        var allCourse = SJ.Dao.list(SJ.KEYS.COURSES) || [];
                        var termTT = allTT.filter(function (t) { return isCurTerm(t && t.term); });
                        var termCourse = allCourse.filter(function (c) { return isCurTerm(c && c.term); });
                        var courseTotal = termTT.length + termCourse.length;
                        if (!courseTotal) { SJ.Utils.alert('当前学期暂无可清除的课程数据', 'info'); return; }
                        SJ.Utils.confirm('确定清除当前学期（' + term + '）的 ' + courseTotal + ' 条课程数据吗？清除后不可恢复。', function () {
                            if (termTT.length) SJ.Dao.save(SJ.KEYS.SCHEDULE_TIMETABLE, allTT.filter(function (t) { return !isCurTerm(t && t.term); }));
                            if (termCourse.length) SJ.Dao.save(SJ.KEYS.COURSES, allCourse.filter(function (c) { return !isCurTerm(c && c.term); }));
                            var allHours = SJ.Dao.list(SJ.KEYS.SCHEDULE_HOURS) || [];
                            if (allHours.some(function (h) { return isCurTerm(h && h.term); })) {
                                SJ.Dao.save(SJ.KEYS.SCHEDULE_HOURS, allHours.filter(function (h) { return !isCurTerm(h && h.term); }));
                            }
                            refreshAfterClear();
                            SJ.Utils.alert('已清除 ' + courseTotal + ' 条课程数据', 'success');
                        });
                    }
                } catch (err) {
                    SJ.Utils.alert('清除失败：' + ((err && err.message) || err), 'error');
                }
            })
            .off('change.entryImport', '#importFile, #ht-import-file, #course-page-file')
            .on('change.entryImport', '#importFile, #ht-import-file, #course-page-file', function () {
                if (entryImportClickedAt && Date.now() - entryImportClickedAt < 60000) {
                    window.__sjAutoImportConfirm = Date.now();
                    window.__sjSilentImportResult = Date.now();
                    entryImportClickedAt = 0;
                }
            });
    });
})();

} catch (e) { console.warn("[数据导入] 初始化跳过", e); }

/* focusImport=1：从顶栏「数据导入」跳过来的落地页，定位并高亮本页的「导入 Excel」按钮 */
(function () {
    var q = location.search || '';
    if (!/[?&]focusImport=1/.test(q)) return;
    var MAP = {
        'roster.html': '#btn-import',
        'head-teacher-management.html': '#ht-import',
        'course-management.html': '#btn-import-course'
    };
    var page = (location.pathname.split('/').pop() || '').toLowerCase();
    // 数据导入弹窗里的「页面导入」会带 imp=选择器 过来，优先用它定位本页的导入按钮
    var mImp = /[?&]imp=([^&]*)/.exec(q);
    var sel = mImp ? decodeURIComponent(mImp[1]) : MAP[page];
    if (!sel) return;
    var st = document.createElement('style');
    st.textContent = '.sj-import-pulse{animation:sjImportPulse 1s ease-in-out 4;box-shadow:0 0 0 3px rgba(217,119,6,.55)!important;}' +
        '@keyframes sjImportPulse{0%,100%{box-shadow:0 0 0 3px rgba(217,119,6,.15);}50%{box-shadow:0 0 0 6px rgba(217,119,6,.55);}}';
    document.head.appendChild(st);
    var tries = 0;
    (function tick() {
        var b = document.querySelector(sel);
        // 名册页的「Excel导入」按钮按类型动态显示，等它可见再去高亮
        if (!b || b.offsetParent === null) {
            if (++tries < 60) return setTimeout(tick, 150);
            return;
        }
        try { b.scrollIntoView({ block: 'center' }); } catch (e) { }
        b.classList.add('sj-import-pulse');
        setTimeout(function () { b.classList.remove('sj-import-pulse'); }, 4200);
        try {
            if (window.SJ && SJ.Utils && SJ.Utils.toast) SJ.Utils.toast('已定位到「导入 Excel」按钮，点它选择文件', 'info');
            else if (window.SJ && SJ.Utils && SJ.Utils.alert) SJ.Utils.alert('已定位到「导入 Excel」按钮，点它选择文件', 'info');
        } catch (e) { }
    })();
})();

/* 数据中心快捷入口：顶栏「数据目录」按钮 */
$(document).on('click', '#btn-open-data-dir', function () {
    try {
        if (window.NativeBridge && typeof NativeBridge.openDataDir === 'function') NativeBridge.openDataDir();
        else if (window.SJ && SJ.Utils && SJ.Utils.toast) SJ.Utils.toast('请在桌面版中使用数据目录功能', 'info');
    } catch (e) {}
});
