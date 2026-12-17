'use strict';

// A bookmark identifies one published weekly interval, not every group in the sport.
function intervalId(dep,card,group,day,time) {
  return 'time:'+JSON.stringify([dep,card.sport,card.trainer,card.venue,card.city,
    group.category,group.stage,day,time]);
}
function intervalButton(dep,card,group,day,time) {
  if (!/^\d{1,2}[:.]\d{2}/.test(time)) return `<span class="schedule-interval">${esc(time)}</span>`;
  const id = intervalId(dep,card,group,day,time);
  const selected = saved.has(id);
  const label = (selected?'Убрать из расписания':'В моё расписание')+', '+weekNames[day]+', '+time;
  return `<button type="button" class="schedule-interval my-time" data-save="${esc(id)}"
    aria-label="${esc(label)}" aria-pressed="${selected}">${ic(selected?'check':'bookmark')} ${esc(time)}</button>`;
}
function savedIntervals() {
  const result=[];
  for (const id of saved) {
    if (typeof id!=='string' || !id.startsWith('time:')) continue;
    try {
      const row = JSON.parse(id.slice(5));
      if (Array.isArray(row) && row.length===9 && dept(row[0]) &&
          Number.isInteger(row[7]) && weekNames[row[7]] && typeof row[8]==='string')
        result.push({id,dep:row[0],sport:row[1],trainer:row[2],venue:row[3],city:row[4],
          category:row[5],stage:row[6],day:row[7],time:row[8]});
    } catch {}
  }
  return result;
}
function scheduleCards(dep) {
  if (dep==='resource') return groupedSchedule(slots());
  if (dep==='sport') return groupedSchedule(sportScheduleSlots());
  if (dep==='mustang') return groupedSchedule(mustangScheduleSlots());
  if (dep==='veterans') return groupedSchedule(feeds.veteransSchedule.scheduleRows||D.feeds.veteransSchedule.scheduleRows||[]);
  return [];
}
function nextTraining(day,time,now=new Date()) {
  const start = time.match(/^(\d{1,2})[:.](\d{2})/);
  if (!start || +start[1]>23 || +start[2]>59) return null;
  const zone = 'Asia/Vladivostok';
  const date = new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const next = new Date(date+'T'+start[1].padStart(2,'0')+':'+start[2]+':00+10:00');
  const weekday = (new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
  next.setUTCDate(next.getUTCDate()+(day-weekday+7)%7);
  if (next<now) next.setUTCDate(next.getUTCDate()+7);
  return next;
}
function myWeek() {
  const intervals = savedIntervals();
  const valid = new Set();
  for (const dep of new Set(intervals.map(x=>x.dep))) {
    for (const card of scheduleCards(dep)) for (const group of card.groups)
      group.times.forEach((times,day)=>times.forEach(t=>valid.add(intervalId(dep,card,group,day,t))));
  }
  const now=new Date();
  for (const item of intervals)
    item.next=valid.has(item.id) ? nextTraining(item.day,item.time,now) : null;
  intervals.sort((a,b)=>(a.next||Infinity)-(b.next||Infinity));
  return `<section class="panel personal"><div class="ask-title">${ic('calendar')}<h2>Моё расписание</h2></div>
    ${intervals.length?`<p class="smalltext">По расписанию на неделю, время Хабаровска. Изменения уточняйте у тренера.</p>`:
    '<p>Откройте расписание и нажмите на время своей тренировки. Здесь появится ближайшее занятие.</p>'}
    ${intervals.map((item,i)=>`<article class="training">
      <span class="eyebrow">${item.next ? (i===0?'Ближайшая · ':'')+item.next.toLocaleDateString('ru-RU',{timeZone:'Asia/Vladivostok',weekday:'short',day:'numeric',month:'long'}) :
      'Нет в текущем расписании · '+shortDays[item.day]}</span>
      <h3>${esc(item.sport)} · ${esc(item.time)}</h3>
      <p>${esc([item.trainer,item.category,item.stage].filter(Boolean).join(' · '))}</p>
      <p>${esc([item.city,item.venue].filter(Boolean).join(', '))}</p>
      <div class="row">${link('schedule?'+new URLSearchParams({dept:item.dep,q:item.sport}),'Сверить расписание','btn secondary small')}
      <button class="btn ghost small" data-save="${esc(item.id)}">Убрать</button></div>
    </article>`).join('')}
    ${link('schedule','Выбрать тренировку','btn small','calendar')}</section>`;
}
function myDocuments() {
  return `<section class="panel personal"><h2>Документы для зачисления</h2>
    <p class="smalltext">Базовый список. Дополнительные требования смотрите в разделе зачисления.</p>
    ${['resource','sport'].map(goal=>{
      const items=D.checklists[goal].items;
      return `<details class="my-docs"><summary>${goal==='sport'?'Спортивная подготовка':'Оздоровительные занятия'}
        <span class="tag" aria-live="polite"></span></summary>
        <ul class="checklist">${documentChecks(goal,items)}</ul>
        ${link('admission?dept='+goal,'Все условия и документы','btn secondary small')}</details>`;
    }).join('')}</section>`;
}
function documentChecks(goal,items) {
  return items.map((text,i)=>`<li><label><input type="checkbox" data-check="docs-20261118-${goal}-${i}"><span>${esc(text)}</span></label></li>`).join('');
}
function bindProgress() {
  document.querySelectorAll('.my-docs').forEach(section=>{
    const update=()=>section.querySelector('.tag').textContent =
      section.querySelectorAll('input:checked').length+' из '+section.querySelectorAll('input').length;
    section.onchange=update;
    update();
  });
}
