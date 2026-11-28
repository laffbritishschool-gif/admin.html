import { supabase, escapeHtml, toast, setLoading } from './app.js';

const esc=escapeHtml;
const days={1:'Monday',2:'Tuesday',3:'Wednesday',4:'Thursday',5:'Friday',6:'Saturday',7:'Sunday'};
const params=()=>new URLSearchParams(location.search);
const root=()=>document.querySelector('.page-content');
function content(html){if(root())root().innerHTML=html;}
function badge(v){return `<span class="badge ${v?'status-active':'status-inactive'}">${v?'Published':'Not Published'}</span>`;}
function t(v){return v?String(v).slice(0,5):'';}

async function adminTimetable(action,body={}){
 const {data,error}=await supabase.functions.invoke('admin-timetable',{body:{action,...body}});
 if(error){let m=error.message||'The timetable request could not be completed.';try{const r=error.context?.clone?await error.context.clone().json():null;if(r?.error)m=r.error}catch{}throw new Error(m)}
 if(!data?.ok)throw new Error(data?.error||'The timetable request could not be completed.');
 return data;
}

async function loadClasses(){
 const {data,error}=await supabase.from('classes').select('id,name,level,description').order('name');
 if(error)throw error;const rows=data||[],ids=rows.map(x=>x.id),counts={};
 if(ids.length){const {data:e,error:ce}=await supabase.from('timetables').select('class_id').in('class_id',ids);if(ce)throw ce;(e||[]).forEach(x=>counts[x.class_id]=(counts[x.class_id]||0)+1);}
 return rows.map(x=>({...x,count:counts[x.id]||0}));
}
async function getClass(id){const {data,error}=await supabase.from('classes').select('id,name,level,description').eq('id',id).maybeSingle();if(error)throw error;if(!data)throw new Error('Class not found.');return data;}
async function loadSchedules(classId,sessionId=null,termId=null){
 let q=supabase.from('timetables').select('id,class_id,session_id,term_id,day_of_week,start_time,end_time,subject_id,teacher_id,room,published,created_at,subjects(name,code),teachers(full_name),classes(name,level),academic_sessions(name),terms(name)').eq('class_id',classId).order('day_of_week').order('start_time');
 if(sessionId)q=q.eq('session_id',sessionId);if(termId)q=q.eq('term_id',termId);const {data,error}=await q;if(error)throw error;return data||[];
}
async function options(table,label){const {data,error}=await supabase.from(table).select(`id,${label}`).order(label);if(error)throw error;return data||[];}
async function classSubjects(classId){const {data,error}=await supabase.from('class_subjects').select('id,subject_id,teacher_id,subjects(id,name,code,is_active),teachers(id,full_name,is_active)').eq('class_id',classId);if(error)throw error;return data||[];}
function classAssignedTeachers(assignments){
 const map=new Map();
 (assignments||[]).forEach(a=>{
  const teacher=a?.teachers;
  if(teacher?.id && teacher.is_active!==false) map.set(teacher.id, teacher);
 });
 return [...map.values()].sort((a,b)=>String(a.full_name||'').localeCompare(String(b.full_name||'')));
}

export async function renderTimetablePage(){
 const id=params().get('class');if(id)return renderClassTimetable(id);
 content(`<div class="result-hero timetable-hero"><div><span class="hero-kicker">ACADEMIC SCHEDULING</span><h2>Class Timetables</h2><p>Select a class to view and manage its weekly timetable.</p></div><a class="btn" href="/timetable">Refresh</a></div><div class="panel"><div class="panel-head"><div><h2>All Classes</h2><p>Choose a class to open its timetable.</p></div></div><div id="tt-classes"><div class="skeleton"></div><div class="skeleton"></div></div></div>`);
 try{const rows=await loadClasses(),el=document.querySelector('#tt-classes');el.innerHTML=rows.length?`<div class="tt-class-grid">${rows.map((c,i)=>`<article class="tt-class-card" style="--delay:${i*45}ms"><div class="tt-class-icon">${esc((c.name||'C').slice(0,2).toUpperCase())}</div><div><span class="section-kicker">${esc(c.level||'CLASS')}</span><h3>${esc(c.name)}</h3><p>${c.count} schedule entr${c.count===1?'y':'ies'}</p></div><a class="btn btn-sm" href="/timetable?class=${encodeURIComponent(c.id)}">View Timetable</a></article>`).join('')}</div>`:'<div class="empty">No classes found.</div>';}catch(e){console.error(e);document.querySelector('#tt-classes').innerHTML='<div class="empty">Could not load classes.</div>';toast(e.message||'Could not load classes.','error');}
}

function renderRows(rows){const el=document.querySelector('#schedule-list');if(!rows.length){el.innerHTML='<div class="empty">No timetable entries for this class yet.</div>';return;}el.innerHTML=`<div class="tt-table-wrap"><table class="tt-table"><thead><tr><th>Day</th><th>Time</th><th>Subject</th><th>Teacher</th><th>Room</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows.map(r=>`<tr><td><strong>${days[r.day_of_week]||r.day_of_week}</strong></td><td>${t(r.start_time)} – ${t(r.end_time)}</td><td>${esc(r.subjects?.name||'—')}<small>${esc(r.subjects?.code||'')}</small></td><td>${esc(r.teachers?.full_name||'Unassigned')}</td><td>${esc(r.room||'—')}</td><td>${badge(!!r.published)}</td><td><a class="btn btn-sm btn-ghost" href="/timetable-edit?id=${encodeURIComponent(r.id)}&class=${encodeURIComponent(r.class_id)}">Edit</a> <button class="btn btn-sm btn-ghost toggle-tt" data-id="${r.id}" data-published="${r.published?'1':'0'}">${r.published?'Unpublish':'Publish'}</button> <button class="btn btn-sm btn-danger delete-tt" data-id="${r.id}">Delete</button></td></tr>`).join('')}</tbody></table></div>`;el.querySelectorAll('.toggle-tt').forEach(b=>b.onclick=()=>toggle(b.dataset.id,b.dataset.published!=='1',rows[0]?.class_id));el.querySelectorAll('.delete-tt').forEach(b=>b.onclick=()=>remove(b.dataset.id,rows[0]?.class_id));}

async function renderClassTimetable(id){
 content(`<div class="detail-topbar"><a class="back-link" href="/timetable">← All Classes</a></div><div class="result-hero timetable-hero"><div><span class="hero-kicker">WEEKLY SCHEDULE</span><h2 id="class-title">Loading class…</h2><p>View every lesson for the week and manage publication.</p></div><a class="btn btn-primary" href="/timetable-edit?class=${encodeURIComponent(id)}">+ Add Timetable</a></div><div class="panel"><div class="panel-head"><div><h2>Timetable</h2><p>Each day can contain as many lessons as needed.</p></div><div class="tt-actions"><button class="btn btn-sm" id="publish-all">Publish All</button><button class="btn btn-sm btn-ghost" id="unpublish-all">Unpublish All</button></div></div><div id="schedule-list"><div class="skeleton"></div><div class="skeleton"></div></div></div>`);
 try{const cls=await getClass(id),rows=await loadSchedules(id);document.querySelector('#class-title').textContent=cls.name;renderRows(rows);document.querySelector('#publish-all').onclick=()=>bulk(id,true);document.querySelector('#unpublish-all').onclick=()=>bulk(id,false);}catch(e){console.error(e);document.querySelector('#schedule-list').innerHTML='<div class="empty">Could not load this timetable.</div>';toast(e.message||'Could not load timetable.','error');}
}

function lessonRow(day,row={},index,subjects,teachers){
 const subjectName=row.subjects?.name||row.subject_name||'';
 return `<div class="tt-lesson-row" data-day="${day}" data-row-id="${row.id||''}"><input type="hidden" name="id" value="${esc(row.id||'')}"><div class="tt-lesson-number">${index+1}</div><label>Start<input data-field="start_time" type="time" value="${t(row.start_time)}" required></label><label>End<input data-field="end_time" type="time" value="${t(row.end_time)}" required></label><label class="tt-subject-field">Subject<input data-field="subject_name" type="text" value="${esc(subjectName)}" placeholder="Type subject name" autocomplete="off" required></label><label>Assigned Teacher<select data-field="teacher_id"><option value="">Unassigned</option>${teachers.filter(x=>x.is_active!==false).map(x=>`<option value="${x.id}" ${row.teacher_id===x.id?'selected':''}>${esc(x.full_name)}</option>`).join('')}</select><small class="tt-assignment-help">Only teachers assigned to this class are listed. The Principal can reassign this lesson among them.</small></label><label>Room<input data-field="room" value="${esc(row.room||'')}" placeholder="Optional"></label><button type="button" class="btn btn-sm btn-danger remove-lesson">Remove</button></div>`;
}

function dayPanel(day,rows,subjects,teachers){return `<section class="tt-day-panel" data-day-panel="${day}"><div class="tt-day-heading"><div><span class="section-kicker">DAY ${day}</span><h3>${days[day]}</h3><p>Add multiple lessons to this day.</p></div><button type="button" class="btn btn-sm add-lesson" data-day="${day}">+ Add Lesson</button></div><div class="tt-lessons" data-day-lessons="${day}">${rows.map((r,i)=>lessonRow(day,r,i,subjects,teachers)).join('')}</div><div class="tt-empty-day" data-empty-day="${day}" ${rows.length?'hidden':''}>No lessons added for ${days[day]}. Use “Add Lesson” to create one.</div></section>`;}

function wireDayTabs(){document.querySelectorAll('.tt-day-tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tt-day-tab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.tt-day-panel').forEach(x=>x.classList.remove('active'));b.classList.add('active');document.querySelector(`[data-day-panel="${b.dataset.day}"]`)?.classList.add('active');});}
function wireRows(subjects,teachers){
 document.querySelectorAll('.add-lesson').forEach(btn=>btn.onclick=()=>{const day=Number(btn.dataset.day),box=document.querySelector(`[data-day-lessons="${day}"]`),n=box.querySelectorAll('.tt-lesson-row').length;box.insertAdjacentHTML('beforeend',lessonRow(day,{},n,subjects,teachers));document.querySelector(`[data-empty-day="${day}"]`)?.setAttribute('hidden','');wireSingleRow(box.lastElementChild,subjects,teachers);});
 document.querySelectorAll('.remove-lesson').forEach(btn=>btn.onclick=()=>{const row=btn.closest('.tt-lesson-row'),day=row.dataset.day;row.remove();const box=document.querySelector(`[data-day-lessons="${day}"]`);if(!box.querySelector('.tt-lesson-row'))document.querySelector(`[data-empty-day="${day}"]`)?.removeAttribute('hidden');renumber(day);});
 document.querySelectorAll('.tt-lesson-row').forEach(row=>wireSingleRow(row,subjects,teachers));
}
function wireSingleRow(row,subjects,teachers){const subject=row.querySelector('[data-field="subject_name"]');if(subject){subject.addEventListener('input',()=>subject.setCustomValidity(''));}}
function renumber(day){document.querySelectorAll(`[data-day-lessons="${day}"] .tt-lesson-number`).forEach((x,i)=>x.textContent=i+1);}
function collectLessons(){const out=[];document.querySelectorAll('.tt-lesson-row').forEach(row=>{const get=n=>row.querySelector(`[data-field="${n}"]`)?.value||'';out.push({id:row.querySelector('[name="id"]')?.value||null,day_of_week:Number(row.dataset.day),start_time:get('start_time'),end_time:get('end_time'),subject_name:get('subject_name').trim(),teacher_id:get('teacher_id')||null,room:get('room')||null});});return out;}

async function resolveSubjectIds(lessons){
 const resolved=new Map();
 for(const lesson of lessons){
  const name=lesson.subject_name.trim();
  if(!name)throw new Error('Enter a subject name for every lesson.');
  const key=name.toLocaleLowerCase();
  if(resolved.has(key)){lesson.subject_id=resolved.get(key);continue;}
  const {data:matches,error:lookupError}=await supabase.from('subjects').select('id,name').ilike('name',name).limit(10);
  if(lookupError)throw lookupError;
  const existing=(matches||[]).find(x=>String(x.name||'').trim().toLocaleLowerCase()===key);
  if(existing){resolved.set(key,existing.id);lesson.subject_id=existing.id;continue;}
  const {data:created,error:createError}=await supabase.from('subjects').insert({name,is_active:true}).select('id').single();
  if(createError)throw new Error(`Could not create subject "${name}": ${createError.message}`);
  resolved.set(key,created.id);lesson.subject_id=created.id;
 }
 return lessons;
}

export async function renderTimetableEditPage(){
 const p=params(),rowId=p.get('id'),classId=p.get('class');
 content(`<div class="detail-topbar"><a class="back-link" href="timetable.html${classId?`?class=${encodeURIComponent(classId)}`:''}">← Back to Timetable</a></div><div class="result-hero timetable-hero"><div><span class="hero-kicker">TIMETABLE BUILDER</span><h2 id="edit-title">Loading…</h2><p>Create or edit the complete weekly timetable. Every day can have multiple lessons.</p></div></div><div class="panel"><div class="tt-editor-intro"><div><span class="section-kicker">PRINCIPAL CONTROL</span><h3>Build and assign the weekly schedule</h3><p>Set the lesson time, subject, room and the teacher responsible for each timetable slot. The teacher list is limited to teachers assigned to this class.</p></div><div class="tt-editor-chip">✓ Principal / Admin only</div></div><div id="builder"><div class="skeleton"></div><div class="skeleton"></div></div></div>`);
 try{
  if(!classId&&!rowId)throw new Error('Class is required.');
  let current=null;if(rowId){const {data,error}=await supabase.from('timetables').select('*').eq('id',rowId).maybeSingle();if(error)throw error;if(!data)throw new Error('Timetable entry not found.');current=data;}
  const cid=current?.class_id||classId,cls=await getClass(cid),allForGroup=await loadSchedules(cid,current?.session_id||null,current?.term_id||null),sessions=await options('academic_sessions','name'),terms=await options('terms','name'),subjects=await classSubjects(cid),teachers=classAssignedTeachers(subjects);
  const sessionId=current?.session_id||sessions.find(x=>x.is_current)?.id||sessions[0]?.id||'',termId=current?.term_id||terms[0]?.id||'';
  document.querySelector('#edit-title').textContent=`${rowId?'Edit':'Add'} Timetable — ${cls.name}`;
  const grouped={1:[],2:[],3:[],4:[],5:[],6:[],7:[]};allForGroup.forEach(r=>(grouped[r.day_of_week]||(grouped[r.day_of_week]=[])).push(r));
  document.querySelector('#builder').innerHTML=`<form id="timetable-builder-form"><div class="tt-builder-top"><label>Academic Session<select id="builder-session" required>${sessions.map(x=>`<option value="${x.id}" ${sessionId===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label><label>Term<select id="builder-term" required>${terms.map(x=>`<option value="${x.id}" ${termId===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label></div><div class="tt-day-tabs">${[1,2,3,4,5].map((d,i)=>`<button type="button" class="tt-day-tab ${i===0?'active':''}" data-day="${d}">${days[d]}</button>`).join('')}<button type="button" class="tt-day-tab add-day-tab" id="add-day-tab">+ Add Day</button></div><div id="extra-day-tabs"></div><div id="tt-day-panels">${[1,2,3,4,5].map(d=>dayPanel(d,grouped[d],subjects,teachers)).join('')}</div><div class="form-actions"><button class="btn btn-primary" id="save-timetable" type="submit">${rowId?'Save Timetable':'Create Timetable'}</button><a class="btn btn-ghost" href="/timetable?class=${encodeURIComponent(cid)}">Cancel</a></div></form>`;
  const availableExtra=[6,7].filter(d=>grouped[d].length);availableExtra.forEach(d=>addExtraDay(d,grouped[d],subjects,teachers));
  wireDayTabs();wireRows(subjects,teachers);
  document.querySelector('#add-day-tab').onclick=()=>{const used=[...document.querySelectorAll('.tt-day-tab:not(.add-day-tab)')].map(x=>Number(x.dataset.day),6);const next=[6,7].find(d=>!used.includes(d));if(!next){toast('All seven days are already available.','info');return;}addExtraDay(next,[],subjects,teachers);wireDayTabs();wireRows(subjects,teachers);document.querySelector(`[data-day="${next}"]`)?.click();};
  document.querySelector('#timetable-builder-form').onsubmit=async e=>{e.preventDefault();const btn=document.querySelector('#save-timetable');setLoading(btn,true,'Saving…');try{const lessons=collectLessons();if(!lessons.length)throw new Error('Add at least one lesson before saving.');const invalid=lessons.find(x=>!x.start_time||!x.end_time||!x.subject_name);if(invalid)throw new Error('Every lesson needs a start time, end time and subject name.');await resolveSubjectIds(lessons);const sid=document.querySelector('#builder-session').value,tid=document.querySelector('#builder-term').value;const originalIds=allForGroup.map(x=>x.id);await adminTimetable('save',{class_id:cid,session_id:sid,term_id:tid,lessons,original_ids:originalIds});toast(rowId?'Timetable updated successfully.':'Timetable created successfully.');location.href=`/timetable?class=${encodeURIComponent(cid)}`;}catch(err){console.error(err);toast(err.message||'Could not save timetable.','error');}finally{setLoading(btn,false);}};
 }catch(e){console.error(e);document.querySelector('#builder').innerHTML=`<div class="empty">${esc(e.message||'Could not load timetable editor.')}</div>`;toast(e.message||'Could not load timetable editor.','error');}
}

function addExtraDay(day,rows,subjects,teachers){const tab=document.createElement('button');tab.type='button';tab.className='tt-day-tab';tab.dataset.day=day;tab.textContent=days[day];const add=document.querySelector('#add-day-tab');add.before(tab);document.querySelector('#tt-day-panels').insertAdjacentHTML('beforeend',dayPanel(day,rows,subjects,teachers));}
async function toggle(id,published,classId){try{await adminTimetable('set_published',{id,published});toast(published?'Schedule published.':'Schedule unpublished.');await renderClassTimetable(classId);}catch(e){toast(e.message||'Could not update schedule.','error');}}
async function remove(id,classId){if(!confirm('Delete this timetable entry?'))return;try{await adminTimetable('delete',{id});toast('Timetable entry deleted.');await renderClassTimetable(classId);}catch(e){toast(e.message||'Could not delete schedule.','error');}}
async function bulk(classId,published){if(!confirm(`${published?'Publish':'Unpublish'} every timetable entry for this class?`))return;try{await adminTimetable('bulk_publish',{class_id:classId,published});toast(published?'All timetable entries published.':'All timetable entries unpublished.');await renderClassTimetable(classId);}catch(e){toast(e.message||'Could not update timetable.','error');}}
