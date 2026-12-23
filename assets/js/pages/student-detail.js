
SJ.onReady(function () {
    if (!SJ.Auth.guard()) return;


    // 从URL 获取学生 ID
    var params = new URLSearchParams(location.search);
    var studentId = params.get('id');
    if (!studentId) { location.replace('roster.html?type=student'); return; }

    var $content = Layout.render('studentDetail', { title: '学籍详情', breadcrumb: '系统首页 / 学生名册 / 学籍详情' });
    // 详情页整页滚动（不启用 is-fill，否则内容被裁、滚不动）
    $content.addClass('student-detail-content');


    // 查找学生
    var student = SJ.Dao.list(SJ.KEYS.STUDENTS).filter(function (s) { return s.id === studentId; })[0];
    if (!student) {
        $content.html('<div class="alert alert-danger m-4">未找到该学生记录，可能已被删除</div>');
        return;
    }


    // 尝YYYY-MM-DD 格式化为中文日期格式（如 2019年0月1日）
    function pad2(n) { return n < 10 ? '0' + n : '' + n; }
    function formatDateCN(dateStr) {
        if (!dateStr) return '-';
        var str = String(dateStr).trim();

        // 已经是中文格式则直接返回（同时对月日补零到2位）
        var cnMatch = str.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
        if (cnMatch) return cnMatch[1] + '年' + pad2(parseInt(cnMatch[2], 10)) + '月' + pad2(parseInt(cnMatch[3], 10)) + '日';
        var match = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
        if (match) {
            return match[1] + '年' + pad2(parseInt(match[2], 10)) + '月' + pad2(parseInt(match[3], 10)) + '日';
        }
        return str;
    }

    var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, student.term || '');
    var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, student.term || '');
    var gradeName = (grades.filter(function (g) { return g.id === student.gradeId; })[0] || {}).name || '-';
    var className = (classes.filter(function (c) { return c.id === student.classId; })[0] || {}).name || '-';
    // 所属班级显示「年级+班级」，如 学前班2班；班级名里已含年级时不重复拼
    var classFull = (function () {
        var g = (gradeName && gradeName !== '-') ? gradeName : '';
        var c = (className && className !== '-') ? className : '';
        if (!c) return g || '-';
        if (g && c.indexOf(g) === 0) return c;
        return g + c;
    })();


    // ========== 渲染页面骨架 ==========
    // 标题与导出的 Excel 保持一致：{学年}{学期}学生学籍详情表
    var termTitle = String(student.term || SJ.Utils.getCurrentTerm() || '').replace(/^(\d{4}-\d{4})/, '$1学年');
    $content.html(
        '<div class="page-header">' +
          '<div class="page-head-text">' +
            '<h1 class="page-title">学生学籍详情</h1>' +
            '<p class="page-desc">' + SJ.Utils.escape(student.name || '') + '</p>' +
          '</div>' +
          '<div class="ds-head-actions" data-ds-tb="1">' +
            '<button class="btn btn-ghost btn-sm" id="btn-back"><i class="bi bi-arrow-left"></i><span>返回列表</span></button>' +
            '<div class="btn-group btn-group-sm" id="headGroup" role="group" title="导出文件头：校内用蓝头，对外（上报/下发）用红头">' +
              '<button type="button" class="btn btn-outline-secondary" data-head="">无</button>' +
              '<button type="button" class="btn btn-outline-danger" data-head="red">红头</button>' +
              '<button type="button" class="btn btn-outline-primary" data-head="blue">蓝头</button>' +
            '</div>' +
            '<button class="btn btn-outline-success btn-sm" id="btn-export-word"><i class="bi bi-file-earmark-word"></i><span>导出Word档案</span></button>' +
            '<div class="ds-more">' +
              '<button type="button" class="btn btn-sm btn-outline-secondary ds-more-btn" aria-haspopup="true" aria-expanded="false"><i class="bi bi-three-dots"></i><span>更多</span></button>' +
              '<div class="ds-menu">' +
                '<button type="button" class="ds-menu-item" id="btn-print-preview"><i class="bi bi-printer"></i><span>打印预览</span></button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +

        // A4 版式：与教职工详情一致的居中纸面
        '<div class="a4-sheet">' +
          '<div class="sheet-head" id="sheetHead"></div>' +
          '<h2 class="sheet-title">' + SJ.Utils.escape(termTitle + '学生学籍详情表') + '</h2>' +

          // 基本信息区（证件照嵌入表格右上角）
          '<div id="infoTable"></div>' +

          // 学籍/住宿异动时间线
          '<div class="sheet-toolbar">' +
            '<h5 class="sheet-section">学籍/住宿异动记录</h5>' +
          '</div>' +
          '<table class="data-table" id="moveTable">' +
            '<thead><tr>' +
              '<th class="col-num" style="width:64px;">序号</th>' +
              '<th style="width:120px;">日期</th><th style="width:90px;">类型</th>' +
              '<th>原因</th><th style="width:110px;">经办人</th>' +
              '<th style="width:110px;">审批人</th><th>备注/返校日</th>' +
            '</tr></thead>' +
            '<tbody id="moveBody"></tbody>' +
          '</table>' +

          // 成绩记录
          '<div class="sheet-toolbar">' +
            '<h5 class="sheet-section">成绩记录</h5>' +
            '<div class="btn-group-action">' +
              '<button class="btn btn-primary btn-sm" id="btn-add-score">录入成绩</button>' +
            '</div>' +
          '</div>' +
          '<table class="data-table score-table">' +
            '<colgroup>' +
              '<col class="c-num"><col class="c-sub"><col class="c-score"><col class="c-lv">' +
              '<col class="c-type"><col class="c-type2"><col class="c-time"><col class="c-act">' +
            '</colgroup>' +
            '<thead><tr>' +
              '<th class="col-num">序号</th>' +
              '<th>学科</th><th>分数</th><th>等级</th>' +
              '<th colspan="2">考试类型</th><th>考试时间</th>' +
              '<th class="cell-actions">操作</th>' +
            '</tr></thead>' +
            '<tbody id="scoreBody"></tbody>' +
          '</table>' +

          // 在校情况
          '<div class="sheet-toolbar">' +
            '<h5 class="sheet-section">在校情况</h5>' +
            '<div class="btn-group-action">' +
              '<button class="btn btn-secondary btn-sm" id="btn-add-resume">添加一行</button>' +
              '<button class="btn btn-primary btn-sm" id="btn-save-resumes">保存</button>' +
            '</div>' +
          '</div>' +
          '<table class="data-table" id="resumeTable">' +
            '<thead><tr>' +
              '<th class="col-num" style="width:64px;">序号</th>' +
              '<th>在校情况</th>' +
              '<th class="cell-actions">操作</th>' +
            '</tr></thead>' +
            '<tbody id="resumeBody"></tbody>' +
          '</table>' +

          // 落款：校名 + 成文日期，靠右
          '<div class="sheet-sign" id="sheetSign"></div>' +
        '</div>'
    );

    // 落款内容（与导出 Word 一致：校名 + 当天日期）
    (function renderSheetSign() {
        var d = new Date();
        var dateStr = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
        $('#sheetSign').html('<div>' + SJ.Utils.escape(SJ.SCHOOL.nameCN) + '</div><div>' + dateStr + '</div>');
    })();


    // ========== 渲染证件照（返回嵌入表格的HTML（==========
    function renderPhotoHtml() {
        // 档案无照片时，自动去「学生证件照/学年学期文件夹/姓名.JPG」找
        var imgHtml = SJ.Utils.photoImgHtml(student.photo, 'student', student.term, student.name);
        return '<div class="detail-photo-inline">' + imgHtml + '</div>' +
               '<div class="detail-photo-btns-inline mt-2">' +
                 '<button class="btn btn-outline-primary btn-sm" id="btn-upload-photo">上传证件照</button>' +
               '</div>';
    }

    function refreshPhotoInTable() {
        var imgHtml = SJ.Utils.photoImgHtml(student.photo, 'student', student.term, student.name);
        $('.detail-photo-inline').html(imgHtml);
    }


    // ========== 渲染基本信息表（5列单表，照片 rowspan，与《学生学籍详情表》模板一致） ==========
    function boarderText(v) {
        return v === '1' ? '住校' : (v === '0' ? '走读' : (v === '2' ? '胶农' : (v === '3' ? '走读+胶农' : (v === '4' ? '住校+胶农' : ''))));
    }
    // 学籍状态兜底：新字段 status 优先；老数据按 dropout 推导
    function detailStatus(s) { if (!s) return '在读'; if (s.status) return s.status; return s.dropout ? '退学' : '在读'; }
    function detailStatusDate(s) { return (s && (s.statusDate || s.dropoutDate)) || ''; }
    function renderInfo() {
        var positionHtml = '';
        if (student.position) {
            positionHtml = SJ.Utils.escape(student.position);
        } else {
            positionHtml = '<span class="text-muted">暂无职务</span>';
        }


        // 7列结构（与模板 A-G 一致）：标签|值|标签|值|标签|值|照片(rowspan=3)
        // 行合并：家庭住址值 B:D；所属班级值 G；类型值 D:G（合并到照片下方）
        var html = '<table class="info-table-with-photo">' +
            '<thead><tr>' +
              '<th colspan="6" class="info-section-head">基本信息</th>' +
              '<th class="info-photo-head">照片</th>' +
            '</tr></thead>' +
            '<tbody>' +
            '<tr>' +
              '<th>学籍号</th><td>' + SJ.Utils.escape(student.studentNo || '-') + '</td>' +
              '<th>姓名</th><td>' + SJ.Utils.escape(student.name || '-') + '</td>' +
              '<th>性别</th><td>' + SJ.Utils.escape(student.gender || '-') + '</td>' +
              '<td rowspan="4" class="photo-cell">' + renderPhotoHtml() + '</td>' +
            '</tr>' +
            '<tr>' +
              '<th>籍贯</th><td>' + SJ.Utils.escape(student.nativePlace || '-') + '</td>' +
              '<th>民族</th><td>' + SJ.Utils.escape(student.ethnicity || '-') + '</td>' +
              '<th>出生日期</th><td>' + (formatDateCN(student.birthday) || '-') + '</td>' +
            '</tr>' +
            '<tr>' +
              '<th>家庭住址</th><td colspan="3">' + SJ.Utils.escape(student.address || '-') + '</td>' +
              '<th>监护人</th><td>' + SJ.Utils.escape(student.guardianName || '-') + '</td>' +
            '</tr>' +
            '<tr>' +
              '<th>监护人电话</th><td>' + SJ.Utils.escape(student.guardianPhone || '-') + '</td>' +
              '<th>入学时间</th><td>' + (formatDateCN(student.enrollDate) || '-') + '</td>' +
              '<th>所属班级</th><td>' + SJ.Utils.escape(classFull) + '</td>' +
            '</tr>' +
            '<tr>' +
              '<th>住校情况</th><td>' + SJ.Utils.escape(boarderText(student.boarder) || '-') + '</td>' +
              '<th>学籍状态</th><td>' + SJ.Utils.escape(detailStatus(student) + (detailStatusDate(student) ? '（' + detailStatusDate(student) + '）' : '')) + '</td>' +
              '<th>类型</th><td colspan="2">' + SJ.Utils.escape(student.remark || '-') + '</td>' +
            '</tr>' +
            '</tbody></table>';
        $('#infoTable').html(html);
    }


    // ========== 照片上传 ==========
    $(document).on('click', '#btn-upload-photo', function () { $('#photoFile').click(); });
    $('#photoFile').on('change', function (e) {
        var file = e.target.files[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) { SJ.Utils.alert('照片不能超过 5MB'); return; }
        var reader = new FileReader();
        reader.onload = function (evt) {
            SJ.Utils.compressPhotoAsync(evt.target.result, 300, 0.7, function (compressed) {
                SJ.AdminGuard.requireAuth('修改学生证件照', function () {
                    student.photo = compressed;
                    var all = SJ.Dao.list(SJ.KEYS.STUDENTS);
                    for (var i = 0; i < all.length; i++) {
                        if (all[i].id === student.id) { all[i].photo = student.photo; break; }
                    }
                    SJ.Dao.save(SJ.KEYS.STUDENTS, all);
                    refreshPhotoInTable();
                    SJ.Utils.alert('证件照上传成功');
                });
            });
        };
        reader.readAsDataURL(file);
    });



    // ========== 学科/考试类型字典加载 ==========
    var subjects = (SJ.Dao.list(SJ.KEYS.SUBJECTS) || []).filter(function (s) { return s.enabled !== false && !s.noExam; });

    // 默认兜底10门学科（即使字典为空）
    var DEFAULT_SUBJECTS = ['语文','数学','佤语','佤数','科学','道法','缅文','英文','文化','电脑'];
    if (subjects.length === 0) {
        subjects = DEFAULT_SUBJECTS.map(function (n) { return { id: SJ.Utils.genId('SB'), name: n, fullScore: 100 }; });
    }
    var examTypes = (SJ.Dao.list(SJ.KEYS.EXAM_TYPES) || []).filter(function (et) { return et.enabled !== false; }).sort(function (a, b) { return (a.sort || 99) - (b.sort || 99); });
    if (examTypes.length === 0) {
        examTypes = [
            { id: SJ.Utils.genId('ET'), name: '单元测试' },
            { id: SJ.Utils.genId('ET'), name: '月考' },
            { id: SJ.Utils.genId('ET'), name: '期中考试' },
            { id: SJ.Utils.genId('ET'), name: '期末考试' },
            { id: SJ.Utils.genId('ET'), name: '其他' }
        ];
    }
    function loadSubjectExamSelects() {
        $('#sc-subject').html('<option value="" disabled selected hidden>请选择学科</option>' +
            subjects.map(function (s) { return '<option value="' + SJ.Utils.escape(s.name) + '">' + SJ.Utils.escape(s.name) + '</option>'; }).join(''));
        $('#sc-examType').html('<option value="" disabled selected hidden>请选择考试类型</option>' +
            examTypes.map(function (et) { return '<option value="' + SJ.Utils.escape(et.name) + '">' + SJ.Utils.escape(et.name) + '</option>'; }).join(''));
    }


    // ========== 成绩管理 ==========
    function getScores() {
        return SJ.Dao.list(SJ.KEYS.SCORES).filter(function (sc) { return sc.studentId === studentId; });
    }

    function scoreLevel(score) {
        if (score >= 90) return '<span class="score-level-high">优秀</span>';
        if (score >= 75) return '<span class="score-level-mid">良好</span>';
        if (score >= 60) return '及格';
        return '<span class="score-level-low">不及格</span>';
    }

    function renderScores() {
        var scores = getScores();
        var html = '';
        if (scores.length === 0) {
            html = '<tr><td colspan="8" class="empty-tip">暂无成绩记录，请点击"录入成绩"添加，或前往「成绩管理」批量录入</td></tr>';
        } else {
            scores.forEach(function (sc, idx) {
                html += '<tr>' +
                    '<td class="col-num">' + (idx + 1) + '</td>' +
                    '<td>' + SJ.Utils.escape(sc.subject) + '</td>' +
                    '<td>' + sc.score + '</td>' +
                    '<td>' + scoreLevel(sc.score) + '</td>' +
                    '<td colspan="2">' + SJ.Utils.escape(sc.examName || sc.examType || '-') + '</td>' +
                    '<td>' + SJ.Utils.escape(sc.examDate || '-') + '</td>' +
                    '<td class="cell-actions">' +
                      '<button class="btn btn-outline-primary btn-sm me-1 btn-edit-score" data-id="' + sc.id + '">编辑</button>' +
                      '<button class="btn btn-outline-danger btn-sm btn-del-score" data-id="' + sc.id + '">删除</button>' +
                    '</td>' +
                '</tr>';
            });
        }
        $('#scoreBody').html(html);
    }


    // 新增成绩
    $('#btn-add-score').on('click', function () {
        $('#scoreModalTitle').text('录入成绩');
        $('#scoreForm')[0].reset();
        $('#sc-id').val('');
        $('#sc-examDate').val(SJ.Utils.today());
        loadSubjectExamSelects();
        new bootstrap.Modal('#scoreModal').show();
    });


    // 编辑成绩
    $content.on('click', '.btn-edit-score', function () {
        var id = $(this).data('id');
        var sc = getScores().filter(function (x) { return x.id === id; })[0];
        if (!sc) return;
        loadSubjectExamSelects();
        $('#scoreModalTitle').text('编辑成绩');
        $('#sc-id').val(sc.id);
        $('#sc-subject').val(sc.subject);
        $('#sc-score').val(sc.score);
        $('#sc-examType').val(sc.examType || '');
        $('#sc-term').val(sc.term || '');
        $('#sc-examDate').val(sc.examDate || '');
        new bootstrap.Modal('#scoreModal').show();
    });


    // 保存成绩
    $('#btn-save-score').on('click', function () {
        var id = $('#sc-id').val();
        var subject = $.trim($('#sc-subject').val());
        var score = parseFloat($('#sc-score').val());
        var examType = $.trim($('#sc-examType').val());
        if (!subject) { SJ.Utils.alert('请选择学科'); return; }
        if (isNaN(score) || score < 0 || score > 1000) { SJ.Utils.alert('请输入有效分数'); return; }
        if (!examType) { SJ.Utils.alert('请选择考试类型'); return; }
        var data = {
            studentId: studentId,
            subject: subject,
            score: score,
            examType: examType,
            examName: examType,
            term: $.trim($('#sc-term').val()),
            examDate: $('#sc-examDate').val()
        };
        if (id) {

            // 修改成绩：需要管理员权限
            SJ.AdminGuard.requireAuth('修改学生成绩', function () {
                SJ.Dao.update(SJ.KEYS.SCORES, id, data);
                SJ.Utils.alert('成绩修改成功');
                bootstrap.Modal.getInstance(document.getElementById('scoreModal')).hide();
                renderScores();
            });
        } else {
            data.id = SJ.Utils.genId('SC');
            SJ.Dao.add(SJ.KEYS.SCORES, data);
            SJ.Utils.alert('成绩录入成功');
            bootstrap.Modal.getInstance(document.getElementById('scoreModal')).hide();
            renderScores();
        }
    });


    // 删除成绩
    $content.on('click', '.btn-del-score', function () {
        var id = $(this).data('id');
        SJ.AdminGuard.requireAuth('删除学生成绩记录', function () {
            SJ.Utils.confirm('确定删除该成绩记录吗？', function(){
                SJ.Dao.remove(SJ.KEYS.SCORES, id);
                SJ.Utils.alert('删除成功');
                renderScores();
            });
        });
    });


    // ========== 履历档案管理（简化版：仅履历内容）==========
    function getResumes() {
        return SJ.Dao.list(SJ.KEYS.RESUMES)
            .filter(function (r) { return r.ownerType === 'student' && r.ownerId === studentId; })
            .sort(function (a, b) {
                return (a.startDate || '').localeCompare(b.startDate || '');
            });
    }

    // 获取该学生的德育记录（只读展示）
    function getMoralRecords() {
        var records = SJ.Dao.list(SJ.KEYS.MORAL_RECORDS) || [];
        return records.filter(function (r) { return r.studentId === studentId; })
            .sort(function (a, b) {
                var aKey = (a.term || '') + '_' + String(a.month || '0');
                var bKey = (b.term || '') + '_' + String(b.month || '0');
                return aKey.localeCompare(bKey);
            });
    }

    // 计算累计值（截至指定记录所在学期的该月）
    function calcMoralCumulative(record) {
        var records = SJ.Dao.list(SJ.KEYS.MORAL_RECORDS) || [];
        var totalDeduct = 0, totalAdd = 0;
        var m = parseInt(record.month);
        records.forEach(function (r) {
            if (r.studentId !== studentId) return;
            if (r.term !== record.term) return;
            if (parseInt(r.month) > m) return;

            // 计算该月扣分
            (r.deductions || []).forEach(function (d) {
                totalDeduct += (d.score || 0) * (d.count || 1);
            });

            // 计算该月加分
            (r.additions || []).forEach(function (d) {
                totalAdd += (d.score || 0) * (d.count || 1);
            });
        });
        return { deduct: totalDeduct, add: totalAdd, total: 100 - totalDeduct + totalAdd };
    }

    // 渲染单条德育记录为多行HTML
    function renderMoralRecordRows(r, isLast) {
        var rows = '';
        var termStr = r.term || '';
        var monthStr = r.month ? r.month + '月' : '';
        var headerText = termStr + (termStr && monthStr ? ' ' : '') + monthStr + ' 德育记录';


        // 第行：学期+月份+德育记录
        rows += '<tr class="moral-head">' +
            '<td>' + SJ.Utils.escape(headerText) + '</td>' +
            '<td class="text-muted">同步自政教管理</td></tr>';


        // 第行：扣分事项标签
        rows += '<tr>' +
            '<td class="moral-deduct">扣分事项：</td>' +
            '<td></td></tr>';

        // 第行：扣分内容
        if (r.deductions && r.deductions.length > 0) {
            var deductParts = r.deductions.map(function (d) {
                return d.text + (d.count > 1 ? '×' + d.count : '') + '(-' + (d.score * d.count) + ')';
            });
            rows += '<tr>' +
                '<td class="moral-deduct" style="padding-left:28px;">' + SJ.Utils.escape(deductParts.join('、')) + '</td>' +
                '<td></td></tr>';
        }


        // 第行：加分事项标签
        rows += '<tr>' +
            '<td class="moral-add">加分事项：</td>' +
            '<td></td></tr>';

        // 第行：加分内容
        if (r.additions && r.additions.length > 0) {
            var addParts = r.additions.map(function (d) {
                return d.text + (d.count > 1 ? '×' + d.count : '') + '(+' + (d.score * d.count) + ')';
            });
            rows += '<tr>' +
                '<td class="moral-add" style="padding-left:28px;">' + SJ.Utils.escape(addParts.join('、')) + '</td>' +
                '<td></td></tr>';
        }


        // 第行：统计
        var cum = calcMoralCumulative(r);
        var totalVal = (r.total !== undefined && r.total !== null) ? r.total : cum.total;
        var statHtml = '<strong>满分：</strong>100分、<strong>本学期累扣：</strong>' + cum.deduct + '分、<strong>累加：</strong>' + cum.add + '分、<strong>考勤和德育：</strong>' + totalVal + '分';
        rows += '<tr>' +
            '<td class="moral-stat">' + statHtml + '</td>' +
            '<td></td></tr>';

        return rows;
    }
    function renderResumes() {
        var list = getResumes();
        var moralList = getMoralRecords();
        var html = '';


        // 先展示德育记录（只读）
        if (moralList.length > 0) {
            moralList.forEach(function (r, idx) {
                var isLast = (idx === moralList.length - 1) && list.length === 0;
                html += renderMoralRecordRows(r, isLast);
            });
        }


        // 再展示手动录入的履历条目（默认只显示文字一行，点「编辑」才出现输入框）
        if (list.length === 0 && moralList.length === 0) {
            html += resumeRowHtml(null);
        } else {
            list.forEach(function (r) { html += resumeRowHtml(r); });
        }
        $('#resumeBody').html(html);
        numberResumeRows();
        if (list.length === 0 && moralList.length === 0) {
            enterResumeEdit($('#resumeBody tr.resume-row').first());
        }
    }

    // 在校情况：只读行（序号 + 文字 + 编辑/删除）
    function resumeRowHtml(r) {
        var txt = (r && r.remark) ? SJ.Utils.escape(r.remark) : '<span class="rs-empty">（未填写）</span>';
        return '<tr class="resume-row" data-id="' + ((r && r.id) || '') + '">' +
            '<td class="rs-text">' + txt + '</td>' +
            '<td class="cell-actions">' +
              '<button class="btn btn-outline-primary btn-sm me-1 btn-edit-resume-row">编辑</button>' +
              '<button class="btn btn-outline-danger btn-sm btn-del-resume-row">删除</button>' +
            '</td></tr>';
    }
    // 单行输入框自动撑高，默认就是一行
    function autoGrowResume($ta) {
        $ta.each(function () {
            this.style.height = 'auto';
            this.style.height = Math.max(34, this.scrollHeight) + 'px';
        });
    }
    // 进入编辑态
    function enterResumeEdit($tr) {
        if (!$tr.length || $tr.find('.rs-content').length) return;
        var txt = $.trim($tr.find('.rs-text').text());
        if (txt === '（未填写）') txt = '';
        $tr.find('.rs-text').html('<textarea class="form-control form-control-sm rs-content" rows="1" placeholder="如：六年级班长 / 校三好学生">' + SJ.Utils.escape(txt) + '</textarea>');
        $tr.find('.cell-actions').html(
            '<button class="btn btn-primary btn-sm me-1 btn-save-resume-row">保存</button>' +
            '<button class="btn btn-secondary btn-sm btn-cancel-resume-row">取消</button>'
        );
        autoGrowResume($tr.find('.rs-content'));
        $tr.find('.rs-content').focus();
    }
    // 退出编辑态（提交）
    function commitResumeRow($tr) {
        var v = $.trim($tr.find('.rs-content').val());
        $tr.find('.rs-text').html(v ? SJ.Utils.escape(v) : '<span class="rs-empty">（未填写）</span>');
        $tr.find('.cell-actions').html(
            '<button class="btn btn-outline-primary btn-sm me-1 btn-edit-resume-row">编辑</button>' +
            '<button class="btn btn-outline-danger btn-sm btn-del-resume-row">删除</button>'
        );
    }
    function resumeRowValue($tr) {
        var $ta = $tr.find('.rs-content');
        if ($ta.length) return $.trim($ta.val());
        var t = $.trim($tr.find('.rs-text').text());
        return (t === '（未填写）') ? '' : t;
    }
    // 在校情况表补「序号」列（与导出的 Excel 表一致）
    function numberResumeRows() {
        $('#resumeBody tr').each(function (i) {
            var $tr = $(this);
            if (!$tr.children('.col-num').length) $tr.prepend('<td class="col-num"></td>');
            $tr.children('.col-num').first().text($tr.hasClass('resume-row') ? (i + 1) : '');
        });
    }
    $('#btn-add-resume').on('click', function () {
        var $tr = $(resumeRowHtml(null));
        $('#resumeBody').append($tr);
        numberResumeRows();
        enterResumeEdit($tr);
    });
    $content.on('click', '.btn-edit-resume-row', function () {
        enterResumeEdit($(this).closest('tr'));
    });
    $content.on('click', '.btn-save-resume-row', function () {
        var $tr = $(this).closest('tr');
        commitResumeRow($tr);
        saveResumeRows(true);            // 行内保存直接落库，导出立刻能取到
    });
    $content.on('click', '.btn-cancel-resume-row', function () {
        var $tr = $(this).closest('tr');
        if ($tr.data('id')) { commitResumeRow($tr); }
        else { $tr.remove(); numberResumeRows(); }
    });
    $content.on('input', '.rs-content', function () { autoGrowResume($(this)); });
    $content.on('click', '.btn-del-resume-row', function () {
        $(this).closest('tr').remove();
        numberResumeRows();
        saveResumeRows(true);            // 删除同样立即落库
    });

    // 直接把「在校情况」表格写回简历库（不弹权限框、不重渲染），导出前调用保证与页面一致
    function persistResumeRows() {
        var existing = SJ.Dao.list(SJ.KEYS.RESUMES).filter(function (r) {
            return r.ownerType === 'student' && r.ownerId === studentId;
        });
        var all = SJ.Dao.list(SJ.KEYS.RESUMES) || [];
        var remaining = all.filter(function (r) { return !(r.ownerType === 'student' && r.ownerId === studentId); });
        var oldMap = {};
        existing.forEach(function (r) { oldMap[(r.remark || '').trim()] = r; });
        $('#resumeBody tr').each(function () {
            var content = resumeRowValue($(this));
            if (!content) return; // 空行跳过
            var reuse = oldMap[content];   // 内容没改就沿用旧 id
            remaining.push({
                id: reuse ? reuse.id : SJ.Utils.genId('RS'),
                ownerType: 'student',
                ownerId: studentId,
                type: '其他',
                title: '',
                remark: content,
                startDate: reuse ? (reuse.startDate || '') : '',
                endDate: reuse ? (reuse.endDate || '') : '',
                org: reuse ? (reuse.org || '') : '',
                createTime: reuse ? (reuse.createTime || SJ.Utils.today()) : SJ.Utils.today()
            });
        });
        SJ.Dao.save(SJ.KEYS.RESUMES, remaining);
    }

    // ========== 学籍/住宿异动时间线 ==========
    function renderMoves() {
        var stuMoves = (SJ.Dao.list(SJ.KEYS.STUDENT_MOVEMENTS) || []).filter(function (m) { return m.studentId === studentId; })
            .map(function (m) { return { kind: '学籍', type: m.type, date: m.date, reason: m.reason, operator: m.operator, approver: m.approver, approveDate: m.approveDate, returnDate: m.returnDate, docId: m.docId, remark: m.remark }; });
        var dormMoves = (SJ.Dao.list(SJ.KEYS.DORM_MOVEMENTS) || []).filter(function (m) { return m.studentId === studentId; })
            .map(function (m) { return { kind: '住宿', type: m.type, date: m.date, reason: m.reason, operator: m.operator, approver: m.approver, approveDate: m.approveDate, fromRoom: m.fromRoom, toRoom: m.toRoom, remark: m.remark }; });
        var list = stuMoves.concat(dormMoves).sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
        var $body = $('#moveBody');
        if (!list.length) {
            $body.html('<tr><td colspan="7" class="empty-tip">暂无异动记录（历史无流水记录不补造，新办理的异动在此留痕）</td></tr>');
            return;
        }
        var rows = list.map(function (m, i) {
            var reason = m.reason || '-';
            var extra = [];
            if (m.returnDate) extra.push('返校日：' + m.returnDate);
            if (m.fromRoom || m.toRoom) extra.push((m.fromRoom || '—') + ' → ' + (m.toRoom || '—'));
            if (m.docId) extra.push('单据：' + m.docId);
            if (m.remark) extra.push(m.remark);
            var note = extra.length ? extra.join('；') : '-';
            var appr = m.approver ? (m.approver + (m.approveDate ? '（' + m.approveDate + '）' : '')) : '-';
            return '<tr>' +
                '<td>' + (i + 1) + '</td>' +
                '<td>' + SJ.Utils.escape(m.date || '-') + '</td>' +
                '<td>' + SJ.Utils.escape((m.kind || '') + '·' + (m.type || '-')) + '</td>' +
                '<td>' + SJ.Utils.escape(reason) + '</td>' +
                '<td>' + SJ.Utils.escape(m.operator || '-') + '</td>' +
                '<td>' + SJ.Utils.escape(appr) + '</td>' +
                '<td>' + SJ.Utils.escape(note) + '</td>' +
            '</tr>';
        });
        $body.html(rows.join(''));
    }

    // 把「在校情况」表格写回简历库（silent=true 时不弹保存成功提示、不重新渲染）
    function saveResumeRows(silent) {
        var existingResumes = SJ.Dao.list(SJ.KEYS.RESUMES).filter(function (r) {
            return r.ownerType === 'student' && r.ownerId === studentId;
        });
        function doSaveResumes() {
            persistResumeRows();
            if (!silent) { SJ.Utils.alert('保存成功'); }
            renderResumes();
        }
        if (existingResumes.length > 0) {
            SJ.AdminGuard.requireAuth('修改/删除学生在校情况', doSaveResumes);
        } else {
            doSaveResumes();
        }
    }
    $('#btn-save-resumes').on('click', function () { saveResumeRows(false); });


    // ========== 返回 ==========
    $('#btn-back').on('click', function () { location.href = 'roster.html?type=student'; });


    // ========== Word 导出 ==========
    // 文件头：无 / 红头 / 蓝头，选择记在本机，下次进页面沿用
    var HEAD_KEY = 'sj_word_head';
    // 默认蓝头（与主系统一致）；'none' 表示用户显式选了「无」，空/null 都回落到蓝头
    var headType = 'blue';
    try {
        var _hv = localStorage.getItem(HEAD_KEY);
        headType = (_hv === null || _hv === '') ? 'blue' : (_hv === 'none' ? '' : _hv);
    } catch (e) { headType = 'blue'; }
    function applyHeadGroup() {
        $('#headGroup [data-head]').each(function () {
            $(this).toggleClass('active', String($(this).attr('data-head') || '') === headType);
        });
        renderSheetHead();
    }

    // 纸面顶部同步显示所选文件头（与导出 Word 一致）
    function renderSheetHead() {
        var DA = window.SJ_DOC_ASSETS || {};
        var a = headType === 'blue' ? DA.headBlue : (headType === 'red' ? DA.headRed : null);
        var $h = $('#sheetHead');
        if (!$h.length) return;
        if (!a || !a.b64) { $h.empty().hide(); return; }
        var src = 'data:image/png;base64,' + a.b64;
        if ($h.attr('data-src') !== src) {
            $h.attr('data-src', src).html('<img alt="文件头" src="' + src + '">');
        }
        $h.show();
    }
    applyHeadGroup();
    $(document).on('click', '#headGroup [data-head]', function () {
        headType = String($(this).attr('data-head') || '');
        try { localStorage.setItem(HEAD_KEY, headType || 'none'); } catch (e) { /* 隐私模式忽略 */ }
        applyHeadGroup();
    });

    $('#btn-export-word').on('click', function () {
        // 证件照兜底：档案没照片时按姓名去数据中心证件照目录取（页面能显示，导出默认不带，必须补）
        student.photo = SJ.Utils.photoForExport(student, 'student', student.term) || student.photo;
        student.gradeName = gradeName;
        student.className = className;
        var doExport = function () {
            // 导出前先把页面上「在校情况」表格（含还没点保存的新增/编辑行）落到库里，保证导出与页面一致
            persistResumeRows();
            WordExport.exportStudentProfile(student, {
                photo: student.photo,
                scores: getScores(),
                resumes: getResumes(),
                moralRecords: getMoralRecords(),
                className: classFull,
                term: student.term,
                headType: headType
            }).then(function (ok) {
                SJ.Utils.alert(ok ? 'Word档案导出成功' : '导出失败');
            });
        };
        // 档案里没照片时，先尝试从已绑定的证件照目录取图，取到再导出
        if (!student.photo && window.SJ && SJ.PhotoDir) {
            SJ.PhotoDir.getPhotoFor(student.name, 'student', student.term).then(function (d) {
                if (d) {
                    student.photo = d;
                    SJ.Dao.patch(SJ.KEYS.STUDENTS, student.id, { photo: d });
                    doExport();
                } else {
                    SJ.Utils.alert('导出为无照片版本：没有取到「' + student.name + '」的证件照。\n请确认文件已放在 数据中心\\当前学期\\证件照\\学生\\' + student.name + '.JPG（放在该文件后会自动读取，无需绑定目录）。');
                }
            });
            return;
        }
        doExport();
    });


    // ========== 打印预览 ==========
    $('#btn-print-preview').on('click', function () {
        var scores = getScores();
        var photoHtml = student.photo
            ? '<img src="' + student.photo + '" style="width:var(--ds-col-w-140);height:190px;object-fit:cover;border:1px solid #333;">'
            : '<div style="width:var(--ds-col-w-140);height:190px;border:1px solid #333;display:flex;align-items:center;justify-content:center;color:#999;font-size:12px;">照片</div>';


        // 基本信息表（打印格式）：统一 5 列单表（无嵌套），边框一致、列对齐精确

        // 分=th(标签) 分=td(值 分=th(标签) 分=td(值 分=td(照片，行1~行 rowspan，备注行也保留照片列)
        var cTh = 'border:1px solid #333 !important;background:#f0f0f0 !important;padding:7px 8px !important;text-align:right !important;width:80px !important;white-space:nowrap !important;font-weight:700 !important;';
        var cTd = 'border:1px solid #333 !important;padding:7px 8px !important;text-align:left !important;white-space:normal !important;word-break:break-all !important;';
        var cPh = 'border:1px solid #333 !important;padding:10px !important;text-align:center !important;vertical-align:middle !important;width:160px !important;';

        var printInfoTableHtml = '<table class="print-info-table" style="width:100%;border-collapse:collapse;table-layout:fixed;">' +
            '<colgroup><col style="width:var(--ds-col-w-80);"><col><col style="width:var(--ds-col-w-80);"><col><col style="width:var(--ds-col-w-80);"><col><col style="width:var(--ds-col-w-160);"></colgroup>' +
            '<tbody>' +
            '<tr>' +
              '<th colspan="6" style="' + cTh + 'text-align:center !important;letter-spacing:2px !important;">基本信息</th>' +
              '<th style="' + cTh + 'width:160px !important;text-align:center !important;">照片</th>' +
            '</tr>' +
            '<tr>' +
              '<th style="' + cTh + '">学籍号</th>' + '<td style="' + cTd + '">' + SJ.Utils.escape(student.studentNo || '-') + '</td>' +
              '<th style="' + cTh + '">姓名</th>'   + '<td style="' + cTd + '">' + SJ.Utils.escape(student.name || '-') + '</td>' +
              '<th style="' + cTh + '">性别</th>'   + '<td style="' + cTd + '">' + SJ.Utils.escape(student.gender || '-') + '</td>' +
              '<td rowspan="4" style="' + cPh + '">' + photoHtml + '</td>' +
            '</tr>' +
            '<tr>' +
              '<th style="' + cTh + '">籍贯</th>' + '<td style="' + cTd + '">' + SJ.Utils.escape(student.nativePlace || '-') + '</td>' +
              '<th style="' + cTh + '">民族</th>' + '<td style="' + cTd + '">' + SJ.Utils.escape(student.ethnicity || '-') + '</td>' +
              '<th style="' + cTh + '">出生日期</th>' + '<td style="' + cTd + '">' + (formatDateCN(student.birthday) || '-') + '</td>' +
            '</tr>' +
            '<tr>' +
              '<th style="' + cTh + '">家庭住址</th>' +
              '<td colspan="3" style="' + cTd + '">' + SJ.Utils.escape(student.address || '-') + '</td>' +
              '<th style="' + cTh + '">监护人</th>' + '<td style="' + cTd + '">' + SJ.Utils.escape(student.guardianName || '-') + '</td>' +
            '</tr>' +
            '<tr>' +
              '<th style="' + cTh + '">监护人电话</th>' + '<td style="' + cTd + '">' + SJ.Utils.escape(student.guardianPhone || '-') + '</td>' +
              '<th style="' + cTh + '">入学时间</th>' + '<td style="' + cTd + '">' + (formatDateCN(student.enrollDate) || '-') + '</td>' +
              '<th style="' + cTh + '">所属班级</th>' + '<td style="' + cTd + '">' + SJ.Utils.escape(classFull) + '</td>' +
            '</tr>' +
            '<tr>' +
              '<th style="' + cTh + '">住校情况</th>' + '<td style="' + cTd + '">' + SJ.Utils.escape(boarderText(student.boarder) || '-') + '</td>' +
              '<th style="' + cTh + '">类型</th>' + '<td colspan="4" style="' + cTd + '">' + SJ.Utils.escape(student.remark || '-') + '</td>' +
            '</tr>' +
            '</tbody></table>';


        // 成绩行
        var scoreTableHtml = '';
        if (scores.length > 0) {
            scoreTableHtml = '<h3 style="text-align:center;font-size:16px;margin:24px 0 10px;">成绩记录</h3>' +
                '<table><thead><tr><th>序号</th><th>学科</th><th>分数</th><th>等级</th><th colspan="2">考试类型</th><th>考试时间</th></tr></thead><tbody>';
            scores.forEach(function (sc, idx) {
                var score = parseFloat(sc.score);
                var lv = isNaN(score) ? '-' : (score >= 90 ? '优秀' : (score >= 75 ? '良好' : (score >= 60 ? '及格' : '不及格')));
                scoreTableHtml += '<tr>' +
                    '<td>' + (idx + 1) + '</td>' +
                    '<td>' + SJ.Utils.escape(sc.subject) + '</td>' +
                    '<td>' + (sc.score !== undefined && sc.score !== null ? sc.score : '-') + '</td>' +
                    '<td>' + lv + '</td>' +
                    '<td colspan="2">' + SJ.Utils.escape(sc.examName || sc.examType || '-') + '</td>' +
                    '<td>' + SJ.Utils.escape(sc.examDate || '-') + '</td>' +
                '</tr>';
            });

            // 平均分行
            var validScores = scores.filter(function (sc) { return !isNaN(parseFloat(sc.score)); });
            var avg = validScores.length > 0
                ? (validScores.reduce(function (s, sc) { return s + parseFloat(sc.score); }, 0) / validScores.length).toFixed(1)
                : '-';
            scoreTableHtml += '<tr><td colspan="2" style="font-weight:700;">平均分</td><td colspan="5" style="font-weight:700;text-align:left;">' + avg + ' 分（元' + scores.length + ' 条记录）</td></tr>';
            scoreTableHtml += '</tbody></table>';
        } else {
            scoreTableHtml = '<p style="text-align:center;color:#999;margin:20px 0;">暂无成绩记录</p>';
        }


        // 在校情况部分（打印也带上，包含德育记录）
        var resumes = getResumes();
        var moralRecords = getMoralRecords();
        var resumeHtml = '';
        if (resumes.length > 0 || moralRecords.length > 0) {
            resumeHtml = '<h3 style="text-align:center;font-size:16px;margin:24px 0 10px;">该生在校情况</h3>' +
                '<table class="resume-print-table" style="width:100%;table-layout:fixed;border-collapse:collapse;"><tbody>';

            // 德育记录（只读展示，拆分多行）
            if (moralRecords.length > 0) {
                moralRecords.forEach(function (r) {
                    var termStr = r.term || '';
                    var monthStr = r.month ? r.month + '月' : '';
                    var headerText = termStr + (termStr && monthStr ? ' ' : '') + monthStr + ' 德育记录';


                    // 第行：学期+月份+德育记录
                    resumeHtml += '<tr><td style="padding:6px;font-size:13px;color:var(--theme-primary);font-weight:600;text-align:left;">' + SJ.Utils.escape(headerText) + '</td></tr>';


                    // 第行：扣分事项标签
                    resumeHtml += '<tr><td style="padding:6px;font-size:13px;color:#c62828;font-weight:600;text-align:left;">扣分事项：</td></tr>';

                    // 第行：扣分内容
                    if (r.deductions && r.deductions.length > 0) {
                        var deductParts = r.deductions.map(function (d) {
                            return d.text + (d.count > 1 ? '×' + d.count : '') + '(-' + (d.score * d.count) + ')';
                        });
                        resumeHtml += '<tr><td style="padding:6px;font-size:13px;color:#c62828;text-align:left;padding-left:20px;">' + SJ.Utils.escape(deductParts.join('、')) + '</td></tr>';
                    }


                    // 第行：加分事项标签
                    resumeHtml += '<tr><td style="padding:6px;font-size:13px;color:#2e7d32;font-weight:600;text-align:left;">加分事项：</td></tr>';

                    // 第行：加分内容
                    if (r.additions && r.additions.length > 0) {
                        var addParts = r.additions.map(function (d) {
                            return d.text + (d.count > 1 ? '×' + d.count : '') + '(+' + (d.score * d.count) + ')';
                        });
                        resumeHtml += '<tr><td style="padding:6px;font-size:13px;color:#2e7d32;text-align:left;padding-left:20px;">' + SJ.Utils.escape(addParts.join('、')) + '</td></tr>';
                    }


                    // 第行：统计
                    var cum = calcMoralCumulative(r);
                    var totalVal = (r.total !== undefined && r.total !== null) ? r.total : cum.total;
                    var statHtml = '<strong>满分：</strong>100分、<strong>本学期累扣：</strong>' + cum.deduct + '分、<strong>累加：</strong>' + cum.add + '分、<strong>考勤和德育：</strong>' + totalVal + '分';
                    resumeHtml += '<tr><td style="padding:6px;font-size:13px;color:#666;text-align:left;">' + statHtml + '</td></tr>';
                });
            }

            // 手动录入的履历
            resumes.forEach(function (r) {
                resumeHtml += '<tr><td style="white-space:pre-wrap;word-break:break-all;overflow:visible;text-align:left;padding:6px;font-size:13px;">' + SJ.Utils.escape(r.remark || '-') + '</td></tr>';
            });
            resumeHtml += '</tbody></table>';
        } else {
            resumeHtml = '<p style="text-align:center;color:#999;margin:20px 0;">暂无在校情况记录</p>';
        }

        var today = new Date();
        var dateStr = today.getFullYear() + '年' + (today.getMonth() + 1) + '月' + today.getDate() + '日';


        // 文件头：选了红头/蓝头就用与导出 Word 同一张文件头图，否则沿用旧版组合头
        var DA = window.SJ_DOC_ASSETS || {};
        var headAsset = headType === 'blue' ? DA.headBlue : (headType === 'red' ? DA.headRed : null);
        var headerHtml = (headAsset && headAsset.b64)
            ? ('<div style="margin-bottom:16px;">' +
                 '<img src="data:image/png;base64,' + headAsset.b64 + '" alt="文件头" style="width:100%;height:auto;display:block;">' +
               '</div>')
            : ('<div style="margin-bottom:16px;">' +
              '<div style="display:flex;align-items:center;gap:30px;margin-bottom:10px;">' +
                '<img src="../tupian/wenjiantou.png" alt="文件头" style="max-width:var(--ds-col-w-280);height:auto;">' +
                '<div style="flex:1;text-align:center;">' +
                  '<h1 style="font-size:28px;color:#d32f2f;margin:0;font-weight:bold;">学生学籍档案</h1>' +
                '</div>' +
              '</div>' +
              '<div style="border-top:3px solid #d32f2f;width:100%;"></div>' +
            '</div>');


        // 落款（与名册打印预览一致）
        var footerHtml =
            '<div style="margin-top:16px;font-size:14px;border-top:2px solid #d32f2f;padding-top:10px;">' +
              '<div style="display:flex;flex-direction:column;align-items:flex-end;">' +
                '<span><b>' + SJ.Utils.escape(SJ.SCHOOL.nameCN) + '</b></span>' +
                '<span>' + dateStr + '</span>' +
              '</div>' +
            '</div>';

        var printHtml =
            '<div class="print-preview-overlay" id="printOverlay">' +
              '<div class="print-preview-container">' +
                '<div class="print-preview-toolbar no-print">' +
                  '<span class="title">打印预览 - 学生学籍档案</span>' +
                  '<div class="d-flex gap-2">' +
                    '<button class="btn btn-primary btn-sm" id="btn-do-print">打印</button>' +
                    '<button class="btn btn-secondary btn-sm" id="btn-close-print">关闭</button>' +
                  '</div>' +
                '</div>' +
                '<div class="print-preview-body">' +
                  '<div class="print-paper">' +
                    headerHtml +
                    '<div style="margin-bottom:20px;">' + printInfoTableHtml + '</div>' +
                    scoreTableHtml +
                    resumeHtml +
                    footerHtml +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>';

        $('body').append(printHtml);
        $('#printOverlay').on('click', function (e) {
            if (e.target === this) { $(this).remove(); restoreMainContent(); }
        });
        $('#btn-close-print').on('click', function () { $('#printOverlay').remove(); restoreMainContent(); });
        $('#btn-do-print').on('click', function () {
            hideMainContent();
            setTimeout(function () {
                try { window.print(); } catch (e) { console.error(e); }
                setTimeout(restoreMainContent, 500);
            }, 200);
        });

        function hideMainContent() {
            $('#app').children().not('.print-preview-overlay').css({
                'display': 'none',
                'visibility': 'hidden'
            });
        }
        function restoreMainContent() {
            $('#app').children().css({
                'display': '',
                'visibility': ''
            });
        }
    });


    // ========== 初始化渲染==========
    renderInfo();
    loadSubjectExamSelects();
    renderScores();
    renderResumes();
    renderMoves();

    // 档案里没有照片时，若已授权证件照目录，则自动取图并写入档案（导出的 Word/Excel 才会带照片）
    if (!student.photo && window.SJ && SJ.PhotoDir) {
        SJ.PhotoDir.getPhotoFor(student.name, 'student', student.term).then(function (dataUrl) {
            if (!dataUrl) return;
            student.photo = dataUrl;
            SJ.Dao.patch(SJ.KEYS.STUDENTS, student.id, { photo: dataUrl });
            refreshPhotoInTable();
        });
    }


    // 嵌入模式（iframe 加载时）：隐藏返回列表按钮，由外层modal 的关闭按钮控制返回
    if (new URLSearchParams(location.search).get('embedded') === '1') {
        $('#btn-back').hide();
    }
});
