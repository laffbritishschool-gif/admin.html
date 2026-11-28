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
async function options(table,label){const fields=table==='terms'?'id,name,session_id,is_current':`id,${label},is_current`;const {data,error}=await supabase.from(table).select(fields).order(label);if(error)throw error;return data||[];}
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

function renderRows(rows){const el=document.querySelector('#schedule-list');if(!rows.length){el.innerHTML='<div class="empty">No timetable entries for this class yet.</div>';return;}el.innerHTML=`<div class="tt-table-wrap"><table class="tt-table"><thead><tr><th>Day</th><th>Time</th><th>Subject</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows.map(r=>`<tr><td><strong>${days[r.day_of_week]||r.day_of_week}</strong></td><td>${t(r.start_time)} – ${t(r.end_time)}</td><td>${esc(r.subjects?.name||'—')}<small>${esc(r.subjects?.code||'')}</small></td><td>${badge(!!r.published)}</td><td><a class="btn btn-sm btn-ghost" href="/timetable-edit?id=${encodeURIComponent(r.id)}&class=${encodeURIComponent(r.class_id)}">Edit</a> <button class="btn btn-sm btn-ghost toggle-tt" data-id="${r.id}" data-published="${r.published?'1':'0'}">${r.published?'Unpublish':'Publish'}</button> <button class="btn btn-sm btn-danger delete-tt" data-id="${r.id}">Delete</button></td></tr>`).join('')}</tbody></table></div>`;el.querySelectorAll('.toggle-tt').forEach(b=>b.onclick=()=>toggle(b.dataset.id,b.dataset.published!=='1',rows[0]?.class_id));el.querySelectorAll('.delete-tt').forEach(b=>b.onclick=()=>remove(b.dataset.id,rows[0]?.class_id));}

async function renderClassTimetable(id){
 content(`<div class="detail-topbar"><a class="back-link" href="/timetable">← All Classes</a></div><div class="result-hero timetable-hero"><div><span class="hero-kicker">SHARED WEEKLY SCHEDULE</span><h2 id="class-title">Loading class…</h2><p>This timetable is shared by every class. Monday to Friday follow the same lesson plan.</p></div><a class="btn btn-primary" href="/timetable-edit?class=${encodeURIComponent(id)}">✎ Edit Shared Timetable</a></div><div class="tt-shared-note"><strong>One timetable for the whole school</strong><span>Any change made here updates Monday–Friday for all classes.</span></div><div class="panel"><div class="panel-head"><div><h2>Weekly Timetable</h2><p id="shared-period">Loading academic session…</p></div></div><div id="schedule-list"><div class="skeleton"></div><div class="skeleton"></div></div></div>`);
 try{
  const cls=await getClass(id),terms=await options('terms','name'),activeTerm=terms.find(x=>x.is_current)||terms[0];
  const rows=activeTerm?await loadSchedules(id,activeTerm.session_id,activeTerm.id):await loadSchedules(id);
  document.querySelector('#class-title').textContent=cls.name;
  const sorted=rows.slice().sort((a,b)=>String(a.start_time).localeCompare(String(b.start_time)));
  const monday=sorted.filter(r=>Number(r.day_of_week)===1);
  const source=monday.length?monday:sorted;
  const first=source[0];
  document.querySelector('#shared-period').textContent=first?[`${first.academic_sessions?.name||'Academic session'}`,first.terms?.name||'Term'].filter(Boolean).join(' · '):'No shared timetable has been created yet.';
  const el=document.querySelector('#schedule-list');
  if(!source.length){el.innerHTML='<div class="empty">No shared timetable has been created yet. Select “Edit Shared Timetable” to build the school timetable.</div>';return;}
  el.innerHTML=`<div class="tt-shared-week">${[1,2,3,4,5].map(day=>`<section class="tt-shared-day"><header><span>DAY 0${day}</span><h3>${days[day]}</h3><small>Same shared lessons</small></header><div class="tt-shared-lessons">${source.map((r,i)=>`<article class="tt-shared-lesson"><span class="tt-shared-time">${t(r.start_time)} – ${t(r.end_time)}</span><strong>${esc(r.subjects?.name||'—')}</strong><small>Lesson ${i+1}</small></article>`).join('')}</div></section>`).join('')}</div>`;
 }catch(e){console.error(e);document.querySelector('#schedule-list').innerHTML='<div class="empty">Could not load this timetable.</div>';toast(e.message||'Could not load timetable.','error');}
}

function lessonRow(day,row={},index){
 const subjectName=row.subjects?.name||row.subject_name||'';
 return `<div class="tt-lesson-row" data-day="${day}" data-row-id="${row.id||''}"><input type="hidden" name="id" value="${esc(row.id||'')}"><div class="tt-lesson-number">${index+1}</div><label>Start<input data-field="start_time" type="time" value="${t(row.start_time)}" required></label><label>End<input data-field="end_time" type="time" value="${t(row.end_time)}" required></label><label class="tt-subject-field">Subject<input data-field="subject_name" type="text" value="${esc(subjectName)}" placeholder="Type subject name" autocomplete="off" required></label><button type="button" class="btn btn-sm btn-danger remove-lesson" aria-label="Remove ${days[day]} lesson">Remove</button></div>`;
}

function dayPanel(day,rows){return `<section class="tt-day-panel" data-day-panel="${day}"><div class="tt-day-heading"><div><span class="section-kicker">DAY ${day}</span><h3>${days[day]}</h3><p>Add multiple lessons to this day.</p></div><button type="button" class="btn btn-sm add-lesson" data-day="${day}">+ Add Lesson</button></div><div class="tt-lessons" data-day-lessons="${day}">${rows.map((r,i)=>lessonRow(day,r,i)).join('')}</div><div class="tt-empty-day" data-empty-day="${day}" ${rows.length?'hidden':''}>No lessons added for ${days[day]}. Use “Add Lesson” to create one.</div></section>`;}

function wireDayTabs(){document.querySelectorAll('.tt-day-tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tt-day-tab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.tt-day-panel').forEach(x=>x.classList.remove('active'));b.classList.add('active');document.querySelector(`[data-day-panel="${b.dataset.day}"]`)?.classList.add('active');});}
function wireRows(){
 document.querySelectorAll('.add-lesson').forEach(btn=>btn.onclick=()=>{const day=Number(btn.dataset.day),box=document.querySelector(`[data-day-lessons="${day}"]`),n=box.querySelectorAll('.tt-lesson-row').length;box.insertAdjacentHTML('beforeend',lessonRow(day,{},n));document.querySelector(`[data-empty-day="${day}"]`)?.setAttribute('hidden','');wireSingleRow(box.lastElementChild);});
 document.querySelectorAll('.tt-lesson-row').forEach(row=>wireSingleRow(row));
}
function wireSingleRow(row){const subject=row.querySelector('[data-field="subject_name"]');if(subject)subject.addEventListener('input',()=>subject.setCustomValidity(''));const removeButton=row.querySelector('.remove-lesson');if(removeButton)removeButton.onclick=()=>{const day=Number(row.dataset.day),box=row.closest('.tt-lessons');row.remove();if(box&&!box.querySelector('.tt-lesson-row'))document.querySelector(`[data-empty-day="${day}"]`)?.removeAttribute('hidden');renumber(day);};}
function renumber(day){document.querySelectorAll(`[data-day-lessons="${day}"] .tt-lesson-number`).forEach((x,i)=>x.textContent=i+1);}
function collectLessons(){const out=[];document.querySelectorAll('.tt-lesson-row').forEach(row=>{const get=n=>row.querySelector(`[data-field="${n}"]`)?.value||'';out.push({id:row.querySelector('[name="id"]')?.value||null,day_of_week:Number(row.dataset.day),start_time:get('start_time'),end_time:get('end_time'),subject_name:get('subject_name').trim(),teacher_id:null,room:null});});return out;}

async function resolveSubjectIds(lessons,classId){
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
 // Subjects entered in the timetable must also be linked to this class.
 // Keep any existing teacher assignment on an existing class-subject row.
 const subjectIds=[...new Set(lessons.map(x=>x.subject_id).filter(Boolean))];
 for(const subjectId of subjectIds){
  const {error:assignmentError}=await supabase.from('class_subjects').upsert(
   {class_id:classId,subject_id:subjectId},
   {onConflict:'class_id,subject_id',ignoreDuplicates:true}
  );
  if(assignmentError)throw new Error(`Could not assign subject to this class: ${assignmentError.message}`);
 }
 return lessons;
}

export async function renderTimetableEditPage(){
 const p=params(),rowId=p.get('id'),classId=p.get('class');
 content(`<div class="detail-topbar"><a class="back-link" href="/timetable${classId?`?class=${encodeURIComponent(classId)}`:''}">← Back to Timetable</a></div><div class="result-hero timetable-hero"><div><span class="hero-kicker">SCHOOL-WIDE TIMETABLE</span><h2 id="edit-title">Loading…</h2><p>Build one lesson plan. It will be applied to Monday–Friday for every class.</p></div></div><div class="tt-shared-note"><strong>Shared timetable mode</strong><span>Saving replaces the selected session and term timetable for all classes. Every weekday will use the same subjects and times.</span></div><div class="panel"><div class="tt-editor-intro"><div><span class="section-kicker">PRINCIPAL CONTROL</span><h3>One timetable for all classes</h3><p>Add each lesson once. Changes to a subject or time are reflected across Monday, Tuesday, Wednesday, Thursday and Friday in every class.</p></div><div class="tt-editor-chip">✓ Principal / Admin only</div></div><div id="builder"><div class="skeleton"></div><div class="skeleton"></div></div></div>`);
 try{
  if(!classId&&!rowId)throw new Error('Open the timetable from a class first.');
  let current=null;if(rowId){const {data,error}=await supabase.from('timetables').select('*').eq('id',rowId).maybeSingle();if(error)throw error;if(!data)throw new Error('Timetable entry not found.');current=data;}
  const cid=current?.class_id||classId,cls=await getClass(cid);
  const sessions=await options('academic_sessions','name'),terms=await options('terms','name');
  const currentTerm=terms.find(x=>x.is_current)||terms[0];
  const sessionId=current?.session_id||currentTerm?.session_id||sessions.find(x=>x.is_current)?.id||sessions[0]?.id||'';
  const termId=current?.term_id||terms.find(x=>x.session_id===sessionId)?.id||'';
  if(!sessionId||!termId)throw new Error('Create a term for the selected academic session before building the timetable.');
  const allForGroup=await loadSchedules(cid,sessionId,termId);
  const baseRows=allForGroup.filter(r=>Number(r.day_of_week)===1);
  const seed=baseRows.length?baseRows:allForGroup;
  document.querySelector('#edit-title').textContent=`Edit Shared Timetable — ${cls.name}`;
  document.querySelector('#builder').innerHTML=`<form id="timetable-builder-form"><div class="tt-builder-top"><label>Academic Session<select id="builder-session" required>${sessions.map(x=>`<option value="${x.id}" ${sessionId===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label><label>Term<select id="builder-term" required>${terms.filter(x=>!x.session_id||x.session_id===sessionId).map(x=>`<option value="${x.id}" ${termId===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label></div><div class="tt-day-panel active"><div class="tt-day-heading"><div><span class="section-kicker">MONDAY TO FRIDAY</span><h3>Shared daily lessons</h3><p>Enter the lesson order and times once. The same schedule will be copied to all five weekdays and every class.</p></div><button type="button" class="btn btn-sm add-lesson" data-day="1">+ Add Lesson</button></div><div class="tt-lessons" data-day-lessons="1">${seed.map((r,i)=>lessonRow(1,r,i)).join('')}</div><div class="tt-empty-day" data-empty-day="1" ${seed.length?'hidden':''}>No lessons added. Use “Add Lesson” to begin.</div></div><div class="form-actions"><button class="btn btn-primary" id="save-timetable" type="submit">Save for All Classes</button><a class="btn btn-ghost" href="/timetable?class=${encodeURIComponent(cid)}">Cancel</a></div></form>`;
  wireRows();
  document.querySelector('#builder-session').onchange=async()=>{
   const sid=document.querySelector('#builder-session').value;
   const available=await options('terms','name');
   const matches=available.filter(x=>x.session_id===sid);
   document.querySelector('#builder-term').innerHTML=matches.length?matches.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join(''):'<option value="">No terms for this session</option>';
  };
  document.querySelector('#timetable-builder-form').onsubmit=async e=>{
   e.preventDefault();const btn=document.querySelector('#save-timetable');setLoading(btn,true,'Saving for all classes…');
   try{
    const lessons=collectLessons();
    if(!lessons.length)throw new Error('Add at least one lesson before saving.');
    const invalid=lessons.find(x=>!x.start_time||!x.end_time||!x.subject_name||x.end_time<=x.start_time);
    if(invalid)throw new Error('Every lesson needs a subject and a valid end time after its start time.');
    await resolveSubjectIds(lessons,cid);
    const sid=document.querySelector('#builder-session').value,tid=document.querySelector('#builder-term').value;
    const result=await adminTimetable('save_shared',{session_id:sid,term_id:tid,lessons});
    toast(`Shared timetable saved: ${result.classes} classes, Monday–Friday.`);
    location.href=`/timetable?class=${encodeURIComponent(cid)}`;
   }catch(err){console.error(err);toast(err.message||'Could not save shared timetable.','error');}
   finally{setLoading(btn,false);}
  };
 }catch(e){console.error(e);document.querySelector('#builder').innerHTML=`<div class="empty">${esc(e.message||'Could not load timetable editor.')}</div>`;toast(e.message||'Could not load timetable editor.','error');}
}

function addExtraDay(day,rows){const tab=document.createElement('button');tab.type='button';tab.className='tt-day-tab';tab.dataset.day=day;tab.textContent=days[day];const add=document.querySelector('#add-day-tab');add.before(tab);document.querySelector('#tt-day-panels').insertAdjacentHTML('beforeend',dayPanel(day,rows));}
async function toggle(id,published,classId){try{await adminTimetable('set_published',{id,published});toast(published?'Schedule published.':'Schedule unpublished.');await renderClassTimetable(classId);}catch(e){toast(e.message||'Could not update schedule.','error');}}
async function remove(id,classId){if(!confirm('Delete this timetable entry?'))return;try{await adminTimetable('delete',{id});toast('Timetable entry deleted.');await renderClassTimetable(classId);}catch(e){toast(e.message||'Could not delete schedule.','error');}}
async function bulk(classId,published){if(!confirm(`${published?'Publish':'Unpublish'} every timetable entry for this class?`))return;try{await adminTimetable('bulk_publish',{class_id:classId,published});toast(published?'All timetable entries published.':'All timetable entries unpublished.');await renderClassTimetable(classId);}catch(e){toast(e.message||'Could not update timetable.','error');}}
