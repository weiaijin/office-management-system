
SJ.onReady(function () {
    if (!SJ.Auth.guard()) return;

    var params = new URLSearchParams(location.search);
    var teacherId = params.get('id');
    if (!teacherId) { location.replace('roster.html?type=teacher'); return; }

    var $content = Layout.render('teacherDetail', { title: '教师信息详情', breadcrumb: '系统首页 / 教职工名册 / 信息详情' });
    $content.addClass('teacher-detail-content');
    if (params.get('embedded') === '1') $content.addClass('teacher-detail-embedded');

    var teacher = SJ.Dao.list(SJ.KEYS.TEACHERS).filter(function (t) { return t.id === teacherId; })[0];
    if (!teacher) {
        $content.html('<div class="alert alert-danger m-4">未找到该教师记录，可能已被删除</div>');
        return;
    }


    // 尝试按 YYYY-MM-DD 格式化为中文日期格式（如 2019年01月01日）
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


    // ========== 页面骨架 ==========
    $content.html(
        '<div class="page-header">' +
          '<div class="page-head-text">' +
            '<h1 class="page-title">教师信息详情</h1>' +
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

        // 教师个人简历表（所有信息均可直接编辑）
        '<div class="detail-info-table" id="infoTable"></div>'
    );


    // ========== 渲染证件照 ==========
    function renderPhotoHtml() {
        var imgHtml = SJ.Utils.photoImgHtml(teacher.photo, 'teacher', SJ.Utils.getCurrentTerm(), teacher.name);
        return '<div class="photo-stack">' +
            '<div class="detail-photo-inline">' + imgHtml + '</div>' +
            '<div class="photo-actions">' +
              '<button type="button" class="btn btn-outline-primary btn-sm" id="btn-upload-photo">上传证件照</button>' +
            '</div>' +
          '</div>';
    }

    function refreshPhotoInTable() {
        var imgHtml = SJ.Utils.photoImgHtml(teacher.photo, 'teacher', SJ.Utils.getCurrentTerm(), teacher.name);
        $('.detail-photo-inline').html(imgHtml);
    }


    // ========== 渲染教师个人简历表 ==========
    function renderInfo() {
        function show(value) {
            if (value === undefined || value === null) return '';
            return SJ.Utils.escape(String(value));
        }
        function input(field, value) {
            return '<textarea rows="1" class="resume-input" data-field="' + field + '">' + show(value) + '</textarea>';
        }
        function recordInput(field, value) {
            return '<textarea rows="1" class="resume-input" data-resume-field="' + field + '">' + show(value) + '</textarea>';
        }
        function resizeResumeInput(element) {
            var minHeight = $(element).closest('.resume-other-table').length ? 26 : 28;
            var row = element.closest('tr');
            var tableCell = element.closest('td');
            if (row) row.style.height = 'auto';
            if (tableCell) tableCell.style.height = 'auto';
            element.style.height = 'auto';
            element.style.height = Math.max(minHeight, element.scrollHeight + 2) + 'px';
        }
        $(document).off('input.resumeAutoHeight change.resumeAutoHeight', '#infoTable .resume-input')
            .on('input.resumeAutoHeight change.resumeAutoHeight', '#infoTable .resume-input', function () {
                resizeResumeInput(this);
            });
        function dateRange(r) {
            var start = r.startDate ? formatDateCN(r.startDate) : '';
            var end = r.endDate ? formatDateCN(r.endDate) : '';
            return start + (end ? (start ? ' 至 ' : '') + end : '');
        }
        function recordRowCount(list) {
            return Math.max(3, list.length + 1);
        }
        function buildRecordRows(list, type, mapValues) {
            var count = recordRowCount(list);
            var html = '';
            for (var i = 0; i < count; i++) {
                var values = mapValues(list[i] || {});
                html += '<tr class="resume-record-row" data-resume-type="' + type + '">';
                values.forEach(function (item) { html += '<td>' + recordInput(item[0], item[1]) + '</td>'; });
                html += '</tr>';
            }
            return html;
        }

        var resumes = getResumes();
        var trainingList = resumes.filter(function (r) { return /培训|进修/.test(r.type || ''); });
        var honorList = resumes.filter(function (r) { return /荣誉|奖励|获奖|奖项/.test(r.type || ''); });
        var workList = resumes.filter(function (r) {
            return trainingList.indexOf(r) === -1 && honorList.indexOf(r) === -1;
        });

        var workRows = buildRecordRows(workList, '工作经历', function (r) {
            return [['range', dateRange(r)], ['org', r.org || ''], ['title', r.title || ''], ['remark', r.remark || '']];
        });
        var trainingRows = buildRecordRows(trainingList, '培训进修', function (r) {
            return [['title', r.title || ''], ['org', r.org || ''], ['range', dateRange(r)], ['certificate', r.certificate || r.assessment || r.remark || '']];
        });
        var honorRows = buildRecordRows(honorList, '所获荣誉', function (r) {
            return [['title', r.title || r.remark || ''], ['org', r.org || ''], ['level', r.level || ''], ['awardDate', r.awardDate || r.startDate || '']];
        });

        var html =
            '<div class="sheet-head" id="sheetHead"></div>' +
            '<div class="teacher-resume-title">' + show(SJ.SCHOOL.nameCN) + '教师个人简历表</div>' +

            // 基本信息
            '<table class="teacher-resume-table resume-basic-table">' +
              '<colgroup>' +
                '<col style="width:9.2%;"><col style="width:20.5%;"><col style="width:9.4%;">' +
                '<col style="width:14%;"><col style="width:4.5%;"><col style="width:13%;">' +
                '<col style="width:7.7%;"><col style="width:7.7%;"><col style="width:14%;">' +
              '</colgroup><tbody>' +
              '<tr><th colspan="9" class="resume-section-title">基本信息</th></tr>' +
              '<tr>' +
                '<th>姓　名</th><td>' + input('name', teacher.name) + '</td>' +
                '<th>性　别</th><td>' + input('gender', teacher.gender) + '</td>' +
                '<th colspan="2">出生日期</th><td colspan="2">' + input('birthday', teacher.birthday) + '</td>' +
                '<td rowspan="4" class="photo-cell">' + renderPhotoHtml() + '</td>' +
              '</tr>' +
              '<tr>' +
                '<th>民　族</th><td>' + input('ethnicity', teacher.ethnicity) + '</td>' +
                '<th>政治面貌</th><td>' + input('politicalStatus', teacher.politicalStatus) + '</td>' +
                '<th colspan="2">入伍(党、团)时间</th><td colspan="2">' + input('militaryDate', teacher.militaryDate) + '</td>' +
              '</tr>' +
              '<tr>' +
                '<th>籍　贯</th><td>' + input('nativePlace', teacher.nativePlace) + '</td>' +
                '<th>身份证号</th><td colspan="2">' + input('idCard', teacher.idCard) + '</td>' +
                '<th colspan="2">婚姻状况</th><td>' + input('maritalStatus', teacher.maritalStatus) + '</td>' +
              '</tr>' +
              '<tr>' +
                '<th>现住址</th><td colspan="3">' + input('address', teacher.address) + '</td>' +
                '<th colspan="2">联系电话</th><td colspan="2">' + input('phone', [teacher.phone, teacher.phone2].filter(function (x) { return x; }).join(' / ')) + '</td>' +
              '</tr>' +
              '</tbody></table>' +

            // 学历学位信息
            '<table class="teacher-resume-table resume-education-table">' +
              '<colgroup>' +
                '<col style="width:9.2%;"><col style="width:20.5%;"><col style="width:9.4%;">' +
                '<col style="width:14%;"><col style="width:4.5%;"><col style="width:13%;">' +
                '<col style="width:7.7%;"><col style="width:7.7%;"><col style="width:14%;">' +
              '</colgroup><tbody>' +
              '<tr><th colspan="9" class="resume-section-title">学历学位信息</th></tr>' +
              '<tr>' +
                '<th>最高学历</th><td>' + input('highestEducation', teacher.highestEducation || teacher.education) + '</td>' +
                '<th>最高学位</th><td>' + input('highestDegree', teacher.highestDegree || teacher.degree) + '</td>' +
                '<th colspan="2">毕业院校</th><td colspan="3">' + input('graduateSchool', teacher.graduateSchool) + '</td>' +
              '</tr>' +
              '<tr>' +
                '<th>毕业时间</th><td>' + input('graduationDate', teacher.graduationDate) + '</td>' +
                '<th>所学专业</th><td colspan="6">' + input('major', teacher.major) + '</td>' +
              '</tr>' +
              '</tbody></table>' +

            // 工作与岗位信息
            '<table class="teacher-resume-table resume-work-table">' +
              '<colgroup>' +
                '<col style="width:9.2%;"><col style="width:20.5%;"><col style="width:9.4%;">' +
                '<col style="width:14%;"><col style="width:4.5%;"><col style="width:13%;">' +
                '<col style="width:7.7%;"><col style="width:7.7%;"><col style="width:14%;">' +
              '</colgroup><tbody>' +
              '<tr><th colspan="9" class="resume-section-title">工作与岗位信息</th></tr>' +
              '<tr>' +
                '<th class="resume-compact-label">参加工作<br>年　月</th><td>' + input('workStartDate', teacher.workStartDate) + '</td>' +
                '<th>任职年月</th><td>' + input('hireDate', teacher.appointmentDate || teacher.hireDate) + '</td>' +
                '<th colspan="2">任教学科</th><td colspan="3">' + input('teachingSubject', teacher.teachingSubject || teacher.subject) + '</td>' +
              '</tr>' +
              '<tr>' +
                '<th>职　务</th><td>' + input('position', teacher.position) + '</td>' +
                '<th>兼任职务</th><td>' + input('concurrentPosition', teacher.concurrentPosition) + '</td>' +
                '<th colspan="2">任教学段</th><td colspan="3">' + input('teachingStage', teacher.teachingStage) + '</td>' +
              '</tr>' +
              '<tr>' +
                '<th>教　龄</th><td>' + input('teachingAge', teacher.teachingAge) + '</td>' +
                '<th>月　薪</th><td>' + input('salary', teacher.salary) + '</td>' +
                '<th colspan="3">公派/军籍/外聘</th><td colspan="2">' + input('employmentType', teacher.employmentType) + '</td>' +
              '</tr>' +
              '</tbody></table>' +

            // 其他信息：工作经历
            '<table class="teacher-resume-table"><tbody>' +
              '<tr><th class="resume-section-title">其他信息</th></tr>' +
              '</tbody></table>' +
            '<table class="teacher-resume-table resume-other-table">' +
              '<colgroup><col style="width:4.6%;"><col style="width:25.1%;"><col style="width:27.8%;"><col style="width:24.8%;"><col style="width:17.7%;"></colgroup>' +
              '<tbody><tr>' +
                '<th class="resume-vertical-label" rowspan="' + (recordRowCount(workList) + 1) + '">工<br>作<br>经<br>历</th>' +
                '<th class="resume-column-header">起止时间</th>' +
                '<th class="resume-column-header">工作单位</th>' +
                '<th class="resume-column-header">职务/岗位</th>' +
                '<th class="resume-column-header">备　注</th>' +
              '</tr>' + workRows + '</tbody></table>' +

            // 培训进修记录
            '<table class="teacher-resume-table resume-other-table">' +
              '<colgroup><col style="width:4.6%;"><col style="width:29.7%;"><col style="width:18.7%;"><col style="width:25.2%;"><col style="width:21.8%;"></colgroup>' +
              '<tbody><tr>' +
                '<th class="resume-vertical-label" rowspan="' + (recordRowCount(trainingList) + 1) + '">培<br>训<br>进<br>修<br>记<br>录</th>' +
                '<th class="resume-column-header">培训/进修项目</th>' +
                '<th class="resume-column-header">培训单位</th>' +
                '<th class="resume-column-header">培训时间</th>' +
                '<th class="resume-column-header">证书/考核情况</th>' +
              '</tr>' + trainingRows + '</tbody></table>' +

            // 所获荣誉
            '<table class="teacher-resume-table resume-other-table">' +
              '<colgroup><col style="width:4.6%;"><col style="width:34.3%;"><col style="width:39.3%;"><col style="width:7.7%;"><col style="width:14.1%;"></colgroup>' +
              '<tbody><tr>' +
                '<th class="resume-vertical-label" rowspan="' + (recordRowCount(honorList) + 1) + '">所<br>获<br>荣<br>誉</th>' +
                '<th class="resume-column-header">荣誉/奖项名称</th>' +
                '<th class="resume-column-header">授予单位</th>' +
                '<th class="resume-column-header">级　别</th>' +
                '<th class="resume-column-header">获奖时间</th>' +
              '</tr>' + honorRows + '</tbody></table>' +

            // 落款：校名 + 成文日期，靠右（与导出 Word 一致）
            '<div class="sheet-sign">' +
              '<div>' + show(SJ.SCHOOL.nameCN) + '</div>' +
              '<div>' + (function () { var d = new Date(); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'; })() + '</div>' +
            '</div>';

        $('#infoTable').html(html);
        renderSheetHead();
        $('#infoTable .resume-input').each(function () {
            resizeResumeInput(this);
        });
        setTimeout(function () {
            $('#infoTable .resume-input').each(function () {
                resizeResumeInput(this);
            });
        }, 0);

        // 档案里没有照片时，若已授权证件照目录，则自动取图写入档案（导出 Word 才会带照片）
        if (!teacher.photo && window.SJ && SJ.PhotoDir && !teacher.__photoSynced) {
            teacher.__photoSynced = true;
            SJ.PhotoDir.getPhotoFor(teacher.name, 'teacher', SJ.Utils.getCurrentTerm()).then(function (dataUrl) {
                if (!dataUrl) return;
                teacher.photo = dataUrl;
                SJ.Dao.patch(SJ.KEYS.TEACHERS, teacher.id, { photo: dataUrl });
                refreshPhotoInTable();
            });
        }
    }

    // ========== 照片上传 ==========
    $(document).on('click', '#btn-upload-photo', function () { $('#photoFile').click(); });
    $('#photoFile').on('change', function (e) {
        var file = e.target.files[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) { SJ.Utils.alert('照片不能超过 5MB'); return; }
        var reader = new FileReader();
        reader.onload = function (evt) {
            // 1200px 宽 / 0.85 质量：兼顾清晰度（满足工作证 600dpi 导出）与 base64 体积
            SJ.Utils.compressPhotoAsync(evt.target.result, 1200, 0.85, function (compressed) {
                SJ.AdminGuard.requireAuth('修改教职工证件照', function () {
                    teacher.photo = compressed;
                    var all = SJ.Dao.list(SJ.KEYS.TEACHERS);
                    for (var i = 0; i < all.length; i++) {
                        if (all[i].id === teacher.id) { all[i].photo = teacher.photo; break; }
                    }
                    SJ.Dao.save(SJ.KEYS.TEACHERS, all);
                    refreshPhotoInTable();
                    SJ.Utils.alert('证件照上传成功');
                });
            });
        };
        reader.readAsDataURL(file);
    });


    // ========== 教师简历信息保存 ==========
    function getResumes() {
        return SJ.Dao.list(SJ.KEYS.RESUMES)
            .filter(function (r) { return r.ownerType === 'teacher' && r.ownerId === teacherId; })
            .sort(function (a, b) {
                return (a.startDate || '').localeCompare(b.startDate || '');
            });
    }

    function collectResumes() {
        var records = [];
        $('#infoTable .resume-record-row').each(function () {
            var $row = $(this);
            var hasValue = false;
            var record = {
                id: SJ.Utils.genId('RS'),
                ownerType: 'teacher',
                ownerId: teacherId,
                type: $row.attr('data-resume-type') || '工作经历',
                title: '',
                remark: '',
                startDate: '',
                endDate: '',
                org: '',
                createTime: SJ.Utils.today()
            };
            $row.find('[data-resume-field]').each(function () {
                var key = $(this).attr('data-resume-field');
                var value = $.trim($(this).val());
                if (value) hasValue = true;
                if (key === 'range') {
                    var parts = value.split(/\s+至\s+/);
                    record.startDate = parts[0] || '';
                    record.endDate = parts.slice(1).join(' 至 ');
                } else {
                    record[key] = value;
                    if (key === 'awardDate') record.startDate = value;
                }
            });
            if (!hasValue) return;
            if (record.type === '培训进修') {
                record.remark = [record.title, record.org, record.certificate].filter(function (x) { return x; }).join(' / ');
            } else if (record.type === '所获荣誉') {
                record.remark = [record.title, record.org, record.level, record.awardDate].filter(function (x) { return x; }).join(' / ');
            }
            records.push(record);
        });
        return records;
    }

    var autoSaveTimer = null;

    function saveTeacherProfile(silent) {
        if (autoSaveTimer) { clearTimeout(autoSaveTimer); autoSaveTimer = null; }
        $('#infoTable [data-field]').each(function () {
            teacher[$(this).attr('data-field')] = $.trim($(this).val());
        });

        var phoneParts = (teacher.phone || '').split('/');
        teacher.phone = $.trim(phoneParts.shift() || '');
        teacher.phone2 = $.trim(phoneParts.join('/'));
        teacher.education = teacher.highestEducation || '';
        teacher.degree = teacher.highestDegree || '';
        teacher.appointmentDate = teacher.hireDate || '';
        teacher.subject = teacher.teachingSubject || '';

        if (!teacher.name) { if (!silent) SJ.Utils.alert('请输入姓名'); return; }
        if (teacher.idCard && !/^[^\s\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]{6,30}$/.test(teacher.idCard)) {
            if (!silent) SJ.Utils.alert('身份证号格式不正确（6~30位，不含空格和汉字）');
            return;
        }
        if (teacher.phone && !SJ.Utils.isValidPhone(teacher.phone)) { if (!silent) SJ.Utils.alert('联系电话格式不正确'); return; }
        if (teacher.phone2 && !SJ.Utils.isValidPhone(teacher.phone2)) { if (!silent) SJ.Utils.alert('电话2格式不正确'); return; }

        var records = collectResumes();
        SJ.AdminGuard.requireAuth('编辑教职工简历信息', function () {
            SJ.Dao.update(SJ.KEYS.TEACHERS, teacherId, teacher);
            var remaining = SJ.Dao.list(SJ.KEYS.RESUMES).filter(function (r) {
                return !(r.ownerType === 'teacher' && r.ownerId === teacherId);
            });
            SJ.Dao.save(SJ.KEYS.RESUMES, remaining.concat(records));
            if (!silent) {
                renderInfo();
                SJ.Utils.alert('教师简历信息保存成功');
            }
        });
    }

    function scheduleTeacherProfileSave() {
        if (autoSaveTimer) clearTimeout(autoSaveTimer);
        autoSaveTimer = setTimeout(function () {
            autoSaveTimer = null;
            saveTeacherProfile(true);
        }, 900);
    }

    $('#infoTable').on('input change', '[data-field], [data-resume-field]', scheduleTeacherProfileSave);
    $('#infoTable').on('focusout', '.resume-input', scheduleTeacherProfileSave);
    $(window).on('beforeunload', function () { if (autoSaveTimer) saveTeacherProfile(true); });


    // ========== 返回 ==========
    $('#btn-back').on('click', function () {
        if (autoSaveTimer) saveTeacherProfile(true);
        location.href = 'roster.html?type=teacher';
    });


    // ========== Word 档案导出（复用既有 WordExport.exportTeacherProfile） ==========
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
        teacher.photo = SJ.Utils.photoForExport(teacher, 'teacher', SJ.Utils.getCurrentTerm()) || teacher.photo;
        var doExport = function () {
            WordExport.exportTeacherProfile(teacher, {
                photo: teacher.photo,
                resumes: getResumes(),
                headType: headType
            }).then(function (ok) {
                SJ.Utils.alert(ok ? 'Word档案导出成功' : '导出失败');
            });
        };
        // 档案里没照片时，先尝试从已绑定的证件照目录取图，取到再导出
        if (!teacher.photo && window.SJ && SJ.PhotoDir) {
            SJ.PhotoDir.getPhotoFor(teacher.name, 'teacher', SJ.Utils.getCurrentTerm()).then(function (d) {
                if (d) {
                    teacher.photo = d;
                    SJ.Dao.patch(SJ.KEYS.TEACHERS, teacher.id, { photo: d });
                    doExport();
                } else {
                    SJ.Utils.alert('导出为无照片版本：没有取到「' + teacher.name + '」的证件照。\n请确认文件已放在 数据中心\\当前学期\\证件照\\教职工\\' + teacher.name + '.JPG（放在该文件后会自动读取，无需绑定目录）。');
                }
            });
            return;
        }
        doExport();
    });


    // ========== 打印预览（白纸黑字，与页面简历表一致） ==========
    $('#btn-print-preview').on('click', function () {
        // 先把当前编辑值回写，保证预览与页面显示一致
        if (autoSaveTimer) saveTeacherProfile(true);

        var $clone = $('#infoTable').clone();
        $clone.find('.resume-input').each(function () {
            var v = $.trim($(this).val());
            var $val = $('<div class="print-resume-value"></div>').text(v || '-');
            $(this).replaceWith($val);
        });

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
                  '<h1 style="font-size:28px;color:#d32f2f;margin:0;font-weight:bold;">教师个人简历表</h1>' +
                '</div>' +
              '</div>' +
              '<div style="border-top:3px solid #d32f2f;width:100%;"></div>' +
            '</div>');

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
                  '<span class="title">打印预览 - 教师个人简历表</span>' +
                  '<div class="d-flex gap-2">' +
                    '<button class="btn btn-primary btn-sm" id="btn-do-print">打印</button>' +
                    '<button class="btn btn-secondary btn-sm" id="btn-close-print">关闭</button>' +
                  '</div>' +
                '</div>' +
                '<div class="print-preview-body">' +
                  '<div class="print-paper">' +
                    headerHtml +
                    '<div style="margin-bottom:20px;">' + $clone.prop('outerHTML') + '</div>' +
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
            $('#app').children().not('.print-preview-overlay').css({ 'display': 'none', 'visibility': 'hidden' });
        }
        function restoreMainContent() {
            $('#app').children().css({ 'display': '', 'visibility': '' });
        }
    });


    renderInfo();


    // 嵌入模式（iframe 加载时）：隐藏返回列表按钮，由外层modal 的关闭按钮控制返回
    if (params.get('embedded') === '1') {
        $('#btn-back').hide();
    }
});
