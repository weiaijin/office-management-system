
SJ.onReady(function () {
    if (!SJ.Auth.guard()) return;
    var $content = Layout.render('headteacher', { title: '班主任管理', breadcrumb: '系统首页 / 教务处 / 班主任管理' });
    var esc = SJ.Utils.escape;

    var term = SJ.Utils.getCurrentTerm();
    var state = { savedAt: null };

    // 自动保存：把本学期班级的班主任字段合并回全量班级数据并落库
    function persist() {
        var allAllClasses = SJ.Dao.list(SJ.KEYS.CLASSES) || [];
        var termSet = {};
        allClasses.forEach(function (c) { termSet[c.id] = { name: c.headTeacher || '', tid: c.headTeacherId || '' }; });
        allAllClasses.forEach(function (c) {
            if (termSet[c.id] !== undefined) {
                c.headTeacher = termSet[c.id].name;
                c.headTeacherId = termSet[c.id].tid;
            }
        });
        SJ.Dao.save(SJ.KEYS.CLASSES, allAllClasses);
        state.savedAt = new Date();
    }
    function fmtTime(d) {
        function p(n) { return n < 10 ? '0' + n : '' + n; }
        return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    }

    // ========== 数据源 ==========
    var allGrades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, term) || SJ.Dao.list(SJ.KEYS.GRADES) || [];
    var allClasses = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term) || [];
    var allTeachers = (SJ.Dao.list(SJ.KEYS.TEACHERS) || []).filter(function (t) {
        if (t.term !== term) return false;
        if (t.resign) return false;
        // 统一口径：任教类别优先（标了后勤才排除），其次职务/职称；部门（如「财务·超市」）不参与判断
        return SJ.Utils.isTeachingStaff(t);
    });
    var gradeMap = {};
    allGrades.forEach(function (g) { gradeMap[g.id] = g.name || ''; });

    // ========== 页面骨架 ==========
    $content.html(
        '<div class="panel">' +
          '<div class="panel-toolbar">' +
            '<div class="search-box">' +
              '<div class="tb-info" id="ht-stats"></div>' +
            '</div>' +
            '<div class="btn-group-action">' +
              '<button class="btn btn-sm btn-outline-secondary" id="ht-template"><i class="bi bi-file-earmark-arrow-down"></i><span>下载模板</span></button>' +
              '<button class="btn btn-sm btn-outline-primary" id="ht-import"><i class="bi bi-upload"></i><span>导入Excel</span></button>' +
              '<button class="btn btn-sm btn-outline-primary" id="ht-export"><i class="bi bi-file-earmark-spreadsheet"></i><span>导出Excel</span></button>' +
              '<div class="ds-more">' +
                '<button type="button" class="btn btn-sm btn-outline-secondary ds-more-btn" aria-haspopup="true" aria-expanded="false"><i class="bi bi-three-dots"></i><span>更多</span></button>' +
                '<div class="ds-menu">' +
                  '<div class="ds-menu-label">危险操作</div>' +
                  '<button type="button" class="ds-menu-item is-danger" id="ht-clear-all"><i class="bi bi-trash3"></i><span>清除班主任</span></button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="ht-grid" id="ht-groups"></div>'
    );

    // ========== 渲染 ==========
    function updateActionGuard() {
        // 导出：系统里没有任何班主任分配数据时禁止导出（模板下载不受限）
        var exportEmpty = allClasses.filter(function (c) { return c.headTeacher || c.headTeacherId; }).length === 0;
        var clearEmpty = allClasses.filter(function (c) { return c.headTeacher; }).length === 0;
        SJ.Utils.emptyActionGuard(exportEmpty, ['#ht-export'], []);
        SJ.Utils.emptyActionGuard(clearEmpty, [], ['#ht-clear-all']);
    }

    function render() {
        updateActionGuard();
        var kw = ($('#ht-search').val() || '').trim();
        var byGrade = {};
        allClasses.forEach(function (c) {
            var gid = c.gradeId || '__none__';
            if (!byGrade[gid]) byGrade[gid] = [];
            byGrade[gid].push(c);
        });
        var gids = allGrades.map(function (g) { return g.id; });
        if (byGrade['__none__']) gids.push('__none__');
        gids = gids.filter(function (gid) { return byGrade[gid]; });

        var total = allClasses.length, assigned = 0;
        var out = '';
        gids.forEach(function (gid) {
            var classes = byGrade[gid];
            classes.sort(function (a, b) { return (a.name || '').localeCompare(b.name || '', 'zh-CN'); });
            if (kw) classes = classes.filter(function (c) { return (c.name || '').indexOf(kw) !== -1; });
            if (!classes.length) return;

            var gname = gid === '__none__' ? '未分类' : (gradeMap[gid] || '未知年级');
            var gAssigned = classes.filter(function (c) { return c.headTeacher; }).length;
            assigned += gAssigned;

            out += '<div class="grade-group">' +
                '<div class="grade-head">' +
                    '<span>' + esc(gname) + '</span>' +
                    '<span class="grade-stats">已设 ' + gAssigned + ' / ' + classes.length + ' 班</span>' +
                '</div>' +
                '<div class="grade-body"><table><tbody>';
            classes.forEach(function (c) {
                var cur = c.headTeacher || '';
                out += '<tr data-class-id="' + esc(c.id) + '">' +
                    '<td class="cls-name">' + esc(c.name || '') + '</td>' +
                    '<td>' + renderTeacherSelect(cur, c.headTeacherId) + '</td>' +
                    '<td>' +
                        (cur ? '<span class="badge badge-success">已设</span>' : '<span class="badge badge-danger">未设</span>') +
                    '</td>' +
                '</tr>';
            });
            out += '</tbody></table></div></div>';
        });
        $('#ht-groups').html(out || '<div class="empty-tip">本学期暂无班级数据，请先在【名册】中添加班级</div>');

        $('#ht-stats').html(
            '<div class="ht-stats-row">' +
              '<span>本学期共 <b>' + total + '</b> 个班级</span>' +
              '<span class="text-success">已设班主任 <b>' + assigned + '</b> 班</span>' +
              '<span class="text-danger">未设 <b>' + (total - assigned) + '</b> 班</span>' +
              (state.savedAt ? '<span class="text-success">已自动保存 ' + fmtTime(state.savedAt) + '</span>' : '') +
            '</div>'
        );

        $('#ht-groups select.ht-select').off('change').on('change', function () {
            var cid = $(this).closest('tr').data('class-id');
            var c = allClasses.filter(function (x) { return x.id === cid; })[0];
            if (c) {
                var tid = $(this).val();
                var t = allTeachers.filter(function (x) { return x.id === tid; })[0];
                c.headTeacherId = tid || '';
                c.headTeacher = t ? t.name : '';
            }
            persist();
            render();
        });
    }

    function renderTeacherSelect(selectedName, selectedId) {
        var cur = selectedId || '';
        if (!cur) {
            var hitT = allTeachers.filter(function (t) { return t.name === selectedName; })[0];
            if (hitT) cur = hitT.id;
        }
        var opts = SJ.Utils.staffOptionGroups(allTeachers, { selected: cur, placeholder: '— 未设置 —' });
        return '<select class="form-select form-select-sm ht-select">' + opts + '</select>';
    }

    // ========== 事件 ==========
    $(document).on('input', '#ht-search', render);
    $(document).on('click', '.ht-clear', function () {
        var cid = $(this).data('id');
        var c = allClasses.filter(function (x) { return x.id === cid; })[0];
        if (c) { c.headTeacher = ''; c.headTeacherId = ''; persist(); render(); }
    });
    // 清除所有班主任分配（仅清除本学期班级的 headTeacher/headTeacherId，不删除班级本身）
    $(document).on('click', '#ht-clear-all', function () {
        var assignedCount = allClasses.filter(function (c) { return c.headTeacher; }).length;
        if (assignedCount === 0) { SJ.Utils.alert('当前没有已设置的班主任，无需清除'); return; }
        SJ.Utils.confirm('确认清除本学期 ' + allClasses.length + ' 个班级的班主任分配吗？\n此操作不可恢复！', function () {
            allClasses.forEach(function (c) { c.headTeacher = ''; c.headTeacherId = ''; });
            persist();
            render();
            SJ.Utils.alert('已清除 ' + assignedCount + ' 个班级的班主任分配，已自动保存', 'success');
        });
    });
    $(document).on('click', '#ht-export', function () {
        if (!allClasses.length) { SJ.Utils.alert('当前学期暂无班级，无法导出', 'warning'); return; }
        if (!allClasses.some(function (c) { return c.headTeacher || c.headTeacherId; })) {
            SJ.Utils.alert('当前学期尚未设置任何班主任，没有可导出的数据', 'warning'); return;
        }
        var schoolName = (SJ.SCHOOL && SJ.SCHOOL.nameCN) || '';
        var headers = ['年级', '班级', '班主任'];
        var COLS = headers.length;
        var rows = [headers.slice()];
        allClasses.forEach(function (c) {
            var gn = gradeMap[c.gradeId] || '';
            rows.push([gn, c.name || '', c.headTeacher || '']);
        });
        var aoa = [[ExcelExport.buildExportTitle(term, '班主任分配名册')]].concat(rows);
        var foot = ExcelExport.appendFooterRows(aoa, COLS, schoolName);
        var ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: COLS - 1 } }].concat(foot.merges);
        ws['!cols'] = [{ wch: 16.9 }, { wch: 12.9 }, { wch: 63.3 }];
        ExcelExport.applyStandardSheetStyle(ws, COLS, aoa.length, { leftAlignCols: [] });
        var wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, '班主任分配');
        ExcelExport.saveWorkbook(wb, ExcelExport.makeFileName(term, '班主任分配名册', '导出'));
    });

    // 模板下载
    $(document).on('click', '#ht-template', function () {
        var headers = ['年级', '班级', '班主任'];
        var COLS = headers.length;
        var rows = [headers.slice()];
        allClasses.forEach(function (c) {
            rows.push([gradeMap[c.gradeId] || '', c.name || '', '']);
        });
        var aoa = [[ExcelExport.buildExportTitle(term, '班主任分配名册')]].concat(rows);
        var ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: COLS - 1 } }];
        ws['!cols'] = [{ wch: 16.9 }, { wch: 12.9 }, { wch: 63.3 }];
        ExcelExport.applyStandardSheetStyle(ws, COLS, aoa.length, { hasFooter: false, leftAlignCols: [] });
        var wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, '班主任分配');
        ExcelExport.saveWorkbook(wb, ExcelExport.makeFileName(term, '班主任分配名册', '模板'));
    });

    // 导入Excel
    var $fileInput = $('<input type="file" id="ht-import-file" accept=".xlsx,.xls" style="display:none;">');
    $('body').append($fileInput);
    $(document).on('click', '#ht-import', function () { $('#ht-import-file').click(); });
    $(document).on('change', '#ht-import-file', function () {
        var file = this.files[0]; if (!file) return;
        var reader = new FileReader();
        reader.onload = function (e) {
            var wb = XLSX.read(e.target.result, { type: 'array' });
            var sheet = wb.Sheets[wb.SheetNames[0]];
            var data = XLSX.utils.sheet_to_json(sheet, { header: 1 });
            if (data.length < 2) { SJ.Utils.alert('Excel 无有效数据'); return; }
            // 自动定位表头行（跳过标题行）：在首列中找到含「班级」的行
            var headerIdx = 0;
            for (var hi = 0; hi < Math.min(5, data.length); hi++) {
                if (data[hi] && data[hi].some(function (c) { return /班级/.test(String(c || '')); })) { headerIdx = hi; break; }
            }
            var header = data[headerIdx];
            var idx = { className: -1, headTeacher: -1, grade: -1 };
            header.forEach(function (h, i) {
                var s = String(h).replace(/[\(（].*[\)）]/g, '').replace(/\s/g, '');
                if (s === '班级' || s === '班级名') idx.className = i;
                if (s === '班主任' || s === '班主任姓名') idx.headTeacher = i;
                if (s === '年级' || s === '年级名') idx.grade = i;
            });
            if (idx.className < 0 || idx.headTeacher < 0) { SJ.Utils.alert('Excel 缺少「班级」或「班主任」列'); return; }

            // 班级名可能跨年级重复（如各年级都有"3班"），优先按「年级+班级」复合匹配；
            // 无年级信息时仅在班级名全校唯一时按名字匹配，避免同名错配
            var comboMap = {}, nameCount = {};
            allClasses.forEach(function (c) {
                comboMap[(gradeMap[c.gradeId] || '') + '|' + (c.name || '')] = c;
                nameCount[c.name || ''] = (nameCount[c.name || ''] || 0) + 1;
            });
            var uniqueNameMap = {};
            allClasses.forEach(function (c) {
                if (nameCount[c.name || ''] === 1) uniqueNameMap[c.name || ''] = c;
            });

            var matched = 0, skippedRows = [], unmatchedCount = 0;
            var errors = [], warnings = [], pending = [];
            for (var r = headerIdx + 1; r < data.length; r++) {
                var row = data[r]; if (!row) continue;
                var cn = String(row[idx.className] || '').trim();
                var ht = String(row[idx.headTeacher] || '').trim();
                var gn = idx.grade >= 0 ? String(row[idx.grade] || '').trim() : '';
                if (!cn) continue;
                var c = null;
                if (gn) c = comboMap[gn + '|' + cn] || null;
                if (!c) c = uniqueNameMap[cn] || null;
                if (!c) {
                    unmatchedCount++;
                    errors.push('第' + (r + 1) + '行：找不到班级「' + (gn ? gn + '/' : '') + cn + '」');
                    if (skippedRows.length < 8) skippedRows.push((gn ? gn + '/' : '') + cn);
                    continue;
                }
                var impT = ht ? allTeachers.filter(function (x) { return x.name === ht; })[0] : null;
                if (ht && !impT) {
                    errors.push('第' + (r + 1) + '行：班主任「' + ht + '」不在教师名册');
                    continue;
                }
                pending.push({ cls: c, ht: ht, impT: impT });
                matched++;
            }

            if (!pending.length && !errors.length) {
                SJ.Utils.alert('Excel 无有效数据');
                return;
            }
            var clearCount = pending.filter(function (p) { return !p.ht; }).length;
            if (clearCount) warnings.push('有 ' + clearCount + ' 个班级的「班主任」为空，确认后将清除这些班级的班主任');
            if (skippedRows.length) warnings.push(SJ.Utils.escape('无法匹配的班级行示例：' + skippedRows.join('、') + (unmatchedCount > skippedRows.length ? ' 等' : '')));

            SJ.Utils.importConfirm({
                title: '导入班主任分配',
                summary: '本次共匹配到 <b>' + matched + '</b> 个班级',
                errors: errors,
                warnings: warnings,
                okText: '确认导入',
                onConfirm: function () {
                    pending.forEach(function (p) {
                        p.cls.headTeacher = p.ht;
                        p.cls.headTeacherId = p.impT ? p.impT.id : '';
                    });
                    persist();
                    render();
                    SJ.Utils.alert('导入完成：匹配 ' + matched + ' 班\n已自动保存', 'success');
                }
            });
        };
        reader.readAsArrayBuffer(file);
        this.value = '';
    });

    render();
});
