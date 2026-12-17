'use strict';

// Questions stay in this tab. Only explicit bookmarks and checklist marks persist.
let conversation = [];
const normalizeQuestion = value => String(value).toLowerCase().replace(/ё/g,'е')
  .replace(/[^а-яa-z0-9]+/g,' ').trim();
const schoolQuestions = schoolFaqSections.flatMap(([,items]) => items);
const questions = [...schoolQuestions,...gtoFaqEntries];
const faqAliases = [
  /провер.*знак|присво.*знак|знак.*присво/,
  /не находит.*уин|уин.*не нахо|забыл.*уин|потерял.*уин|восстанов.*уин/,
  /втор.*уин|два уин|дубл.*уин|уин.*втор/,
  /знак.*госуслуг|госуслуг.*знак/,
  /пропал.*результат|результат.*пропал/,
  /когда.*знак|срок.*знак/,
  /ошиб.*фио|фио.*ошиб/,
  /регистр.*ребен|регистр.*14 лет/,
  /гто.*(инвалид|овз)|(инвалид|овз).*гто/
];
function faqMatches(text) {
  const q = normalizeQuestion(text);
  if (!q) return [];
  const exact = questions.find(([title]) => normalizeQuestion(title) === q);
  if (exact) return [exact];
  const alias = faqAliases.findIndex(pattern => pattern.test(q));
  if (alias >= 0) return [gtoFaqEntries[alias]];
  return questions.filter(([title]) => normalizeQuestion(title).includes(q));
}
function faqAction([,,target,label]) {
  return label ? link(target,label,'btn secondary small') : ext(target,'Официальный источник');
}
function searchQuestions(q) {
  const found = faqMatches(q);
  if (!found.length) return '';
  return `<div class="section-head"><h2>Частые вопросы · ${found.length}</h2></div>
    <div class="list">${found.map(entry=>faqItem(entry[0],entry[1],faqAction(entry))).join('')}</div>`;
}

const cityPatterns = [
  [/хабаровск/,'Хабаровск'],[/комсомольск/,'Комсомольск-на-Амуре'],[/бикин/,'Бикин'],
  [/советск.{1,5}гаван/,'Советская Гавань'],[/пиван/,'Пивань'],[/амурск/,'Амурск'],[/ванин/,'Ванино']
];
const sportPatterns = [
  [/плаван|бассейн|плавать/,'Плавание'],[/иппотерап|верхов|лошад/,'верховая'],
  [/конн/,'конный'],[/теннис/,'теннис'],[/футбол/,'футбол'],[/волейбол/,'волейбол'],
  [/хокке/,'хоккей'],[/бокс/,'бокс'],[/ритмик/,'ритмик'],[/офп|общефизическ/,'ОФП'],
  [/шахмат/,'шахмат'],[/шашк/,'шашк'],[/танц/,'танц'],[/стрельб.*лук/,'лука'],
  [/стрельб/,'стрельб'],[/атлетик/,'атлетик'],[/борьб/,'борьб'],[/тхэквондо/,'тхэквондо'],
  [/метани.*нож/,'метание ножа'],
  ...['пауэрлифтинг','футзал','дзюдо','самбо','дартс','бильярд'].map(name=>[new RegExp(name),name])
];
const categoryPatterns = [
  [/пода|опорно двигат/,'ПОДА'],[/зрени|слеп/,'Нарушение зрения'],
  [/слух|глух/,'Нарушение слуха'],[/интеллектуальн|(?:^| )лин(?: |$)/,'ЛИН'],[/цп/,'ЦП']
];
function filteredActivities({dept:dep,q,category,city,age}) {
  return D.activities.filter(a=>{
    const minimum = a.id==='r13' && ['ПОДА','Нарушение зрения'].includes(category) ? 18 : a.minAge;
    return (!dep || a.dept===dep || dep==='mustang' && a.name==='Адаптивная верховая езда'
      || dep==='veterans' && a.categories.includes('СВО'))
      && (!q || match(JSON.stringify(a),q)) && (!category || a.categories.includes(category))
      && (!city || match(a.city,city)) && (!age || !minimum || minimum<=Number(age));
  });
}
function activityReply(filters) {
  const results = filteredActivities(filters);
  const known = results.filter(a=>a.minAge);
  const first = known[0] || results[0];
  const catalogUrl = 'catalog?'+new URLSearchParams(filters);
  if (!first) return {
    filters, text:'По этим условиям занятий нет в каталоге. Уточните у школы, какие группы доступны.',
    actions:link(catalogUrl,'Изменить условия')+link('contacts','Контакты')
  };
  const goal = first.dept;
  const query = {r2:'конный',r3:'футбол',r12:'бокс'}[first.id] || filters.q || '';
  const summary = [filters.city, filters.age && 'Возраст — '+filters.age, filters.category].filter(Boolean).join(' · ');
  const info = filters.q ? activityName(first.name)+' · '+deptName(goal) : '';
  const notes = [];
  if (filters.age) {
    if (known.length && filters.q) notes.push(first.id==='r13' ?
      'При нарушении слуха принимают с 8 лет, при нарушении зрения или ПОДА — с 18 лет.' :
      'Есть группы с '+first.minAge+' лет.');
    else if (known.length) notes.push('Подходят по минимальному возрасту — '+known.length+'.');
    if (results.length>known.length) notes.push('Вариантов без указания возраста — '+(results.length-known.length)+'.');
  }
  notes.push('Уточните группу и наличие мест у специалиста.');
  return {filters, text:[info,summary,notes.join(' ')].filter(Boolean).join('\n'),
    actions:link(catalogUrl,'Занятия · '+results.length,'btn small')+
      link('schedule?'+new URLSearchParams({dept:goal,q:query,city:filters.city||''}),'Расписание')+
      link('admission?'+new URLSearchParams({dept:goal,activity:first.name,category:filters.category||''}),'Документы')+
      link('dept/'+goal+'?tab=contact','Связаться')};
}
function answerQuestion(text, previous={}) {
  const q = normalizeQuestion(text);
  const reply = (text,target,label) => ({text,actions:link(target,label)});
  const found = faqMatches(q);
  if (found.length===1 && (normalizeQuestion(found[0][0])===q || faqAliases.some(r=>r.test(q))))
    return {text:found[0][1],actions:faqAction(found[0])};
  if (/уин/.test(q)) return reply('Вопросы об УИН и восстановлении результатов собраны в разделе ГТО.','dept/gto?tab=faq','Вопросы об УИН');
  const sport = sportPatterns.find(([pattern])=>pattern.test(q))?.[1];
  const gto = /гто/.test(q);
  if (/результат|протокол/.test(q)) return reply('Найдите протокол по названию соревнования.',
    'documents?kind=Протокол'+(gto?'&dept=gto':''),'Протоколы');
  if (/соревн|мероприят|чемпион|первенств|турнир|фестив|календар/.test(q)) {
    const query = new URLSearchParams();
    if (sport) query.set('q',sport);
    if (gto) query.set('dept','gto');
    const event = currentEvents().find(e=>(!sport || match(e.title,sport)) && (!gto || e.ownerDept==='gto'));
    return reply(event ? `${event.title}\n${event.dateLabel} · ${event.place}\nУточните дату у организатора.` :
      'Ближайших событий по запросу в списке нет. Проверьте календарный план школы.',
      'events?'+query,'Календарь мероприятий');
  }
  if (gto) return reply('В центре ГТО можно узнать нормативы, условия участия и перечень документов.','dept/gto?tab=classes','Пройти ГТО');
  if (/ветеран|(?:^| )сво(?: |$)/.test(q)) return reply('Условия поддержки, расписание и документы собраны в разделе для участников СВО.','dept/veterans','Участники СВО');
  if (/мустанг/.test(q)) return reply('В клубе можно согласовать верховую езду и экскурсии.','dept/mustang?tab=classes','Услуги и цены');
  if (/ваканс|работа|трудоустр/.test(q)) return reply('Посмотрите вакансии и контакты отдела кадров.','jobs','Вакансии');
  const city = cityPatterns.find(([re])=>re.test(q))?.[1];
  const category = categoryPatterns.find(([re])=>re.test(q))?.[1];
  const age = q.match(/(?:^| )(\d{1,3}) *(?:лет|год|года|году)(?: |$)/)?.[1];
  const dep = /спортподготов|спортивн[а-я]* подготов|профессион/.test(q) ? 'sport' :
    /оздоров|ресурсн/.test(q) ? 'resource' : '';
  const filters = {...previous};
  if (sport) filters.q=sport;
  if (city) filters.city=city;
  if (age && Number(age)<=110) filters.age=age;
  if (category) filters.category=category;
  if (dep) filters.dept=dep;
  if (sport || city || age || category || dep || (Object.keys(previous).length &&
      /распис|когда|где|адрес|документ|запис|контакт|позвон|во сколько/.test(q)))
    return activityReply(filters);
  if (/распис|когда|во сколько/.test(q)) return reply('Выберите подразделение, тренера или занятие. Нажмите на время тренировки, чтобы добавить её в «Моё».','schedule','Расписание');
  if (/пробн|документ|запис|зачис/.test(q)) return reply('Для оздоровительных занятий сначала согласуйте пробное посещение. Для спортивной подготовки обсудите с отделом программу и этап.','admission','Порядок и документы');
  if (/где|адрес|площад|место/.test(q)) return reply('Выберите площадку, чтобы увидеть адрес и маршрут.','venues','Площадки');
  if (/контакт|телефон|связ|позвон|сотрудник/.test(q)) return reply('Выберите отдел, чтобы позвонить или оставить обращение.','contacts','Контакты школы');
  if (/заняти|подобр/.test(q)) return reply('Укажите возраст, город или вид спорта. Например, «плавание в Хабаровске».','catalog','Каталог занятий');
  return reply('Не нашёл точного ответа. Попробуйте указать вид спорта или обратитесь в школу.','contacts','Связаться со школой');
}

function assistantPanel() {
  const last = conversation.at(-1);
  const prompts = last?.filters ? [
    ...(!last.filters.city?['В Хабаровске','В Комсомольске-на-Амуре']:[]),
    ...(!last.filters.age?['Для ребёнка 8 лет']:[]),
    ...(!last.filters.q?['Плавание','Настольный теннис']:[])
  ] :
    ['Как записаться?','Расписание','Проверить знак ГТО','Найти протокол','Где занимаются?'];
  return `<section class="panel ask-panel" aria-label="Помощник школы">
    <div class="ask-title">${ic('message')}<strong>Помощник школы</strong>
      ${last?'<button type="button" class="btn ghost small" data-reset-chat>Начать заново</button>':''}</div>
    ${last?`<div class="ask-question">${esc(last.question)}</div>
      <div class="ask-answer" tabindex="-1" role="status">${esc(last.text)}</div>
      <div class="row">${last.actions}</div>`:
      '<p>Подберу занятия, найду соревнования и отвечу на вопросы о ГТО.</p>'}
    <form id="ask-school">
      <input aria-label="Ваш вопрос" placeholder="${last?'Задайте ещё вопрос':'Плавание с 8 лет'}" maxlength="240" autocomplete="off" required>
      <button class="btn" aria-label="Задать вопрос">${ic('arrow')}</button>
    </form>
    <div class="ask-prompts">${prompts.map(q=>`<button class="chip" data-ask="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <p class="smalltext">Вопросы видны в «Моё» до перезагрузки страницы. Не указывайте личные данные.</p>
  </section>`;
}
function askSchool(question) {
  const text = question.trim();
  if (!text) return;
  const answer = answerQuestion(text,conversation.at(-1)?.filters);
  conversation = [...conversation.slice(-9),{question:text,...answer}];
  render();
  $('.ask-answer').focus({preventScroll:true});
  $('.ask-panel').scrollIntoView({block:'start'});
}
function bindAssistant() {
  const form = $('#ask-school');
  if (form) form.onsubmit = e=>{e.preventDefault();askSchool(form.querySelector('input').value);};
  document.querySelectorAll('[data-ask]').forEach(button=>button.onclick=()=>askSchool(button.dataset.ask));
  document.querySelectorAll('[data-reset-chat]').forEach(button=>button.onclick=()=>{
    conversation=[];
    render();
    $('#ask-school input')?.focus();
  });
}
function recentQuestions() {
  if (!conversation.length) return '';
  return `<section class="panel personal"><h2>Недавние вопросы</h2>
    ${[...conversation].reverse().map(entry=>faqItem(entry.question,entry.text,entry.actions)).join('')}
    <div class="row">${link('faq','Продолжить разговор')}
    <button class="btn ghost small" data-reset-chat>Очистить историю</button></div></section>`;
}
