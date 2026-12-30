import './style.css';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { SQLiteConnection, CapacitorSQLite } from '@capacitor-community/sqlite';
import * as XLSX from 'xlsx';
import initSqlJs from 'sql.js';
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { showToast } from './components/toast.js';
import { showDialog } from './components/dialog.js';

const BulkSms = registerPlugin('BulkSms');
const BackgroundSms = registerPlugin('SmsBackground');
const FilePicker = registerPlugin('FilePicker');
const PdfShare = registerPlugin('PdfShare');
const Contacts = registerPlugin('Contacts');
const ApkUpdater = registerPlugin('ApkUpdater');
const $ = (selector) => document.querySelector(selector);
const isAndroid = Capacitor.getPlatform() === 'android';
const state = {
  rows: [], history: [], db: null, simId: -1, running: false, paused: false,
  queueStarted: false, reportShown: false, sent: 0, failed: 0, startedAt: 0,
  downloadedApk: null, downloadingApk: false, installingApk: false,
  pendingSource: null, pendingRows: [], sourceKind: '', sourceNames: [],
  currentSource: '', cancelRequested: false,
  contacts: [], contactNames: new Map(), showContactNames: localStorage.getItem('wasel_show_contact_names') === 'true'
};
const app = $('#app');

app.innerHTML = `
<header class="topbar" id="homeBar">
  <b class="bar-title">واصل SMS</b>
  <div class="bar-actions">
    <button id="historyOpen" class="icon-btn" type="button" title="سجل الرسائل" aria-label="سجل الرسائل">
      <svg viewBox="0 0 24 24"><path d="M8 5h12M8 12h12M8 19h12M3 5h.01M3 12h.01M3 19h.01"/></svg>
    </button>
    <button id="settingsOpen" class="icon-btn" type="button" title="الإعدادات" aria-label="الإعدادات">
      <svg viewBox="0 0 24 24"><path d="M9.7 4.1a2.3 2.3 0 0 1 4.6 0 2.3 2.3 0 0 0 3.3 1.9 2.3 2.3 0 0 1 2.3 4 2.3 2.3 0 0 0 0 3.9 2.3 2.3 0 0 1-2.3 4 2.3 2.3 0 0 0-3.3 1.9 2.3 2.3 0 0 1-4.6 0 2.3 2.3 0 0 0-3.3-1.9 2.3 2.3 0 0 1-2.3-4 2.3 2.3 0 0 0 0-3.9 2.3 2.3 0 0 1 2.3-4 2.3 2.3 0 0 0 3.3-1.9Z"/><circle cx="12" cy="12" r="3"/></svg>
    </button>
  </div>
</header>
<main id="homePage">
  <section class="panel import-panel">
    <h2>استيراد الرسائل</h2>
    <button id="chooseFile" class="import-button" type="button">
      <span class="import-icon"><svg viewBox="0 0 24 24"><path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v4h16v-4"/></svg></span>
      <span>استيراد ملف الرسائل</span>
    </button>
    <p class="helper-text">يمكن الاستيراد من ملفات CSV و XLS و XLSX و DB</p>
    <input id="webFile" type="file" accept=".csv,.xls,.xlsx,.db,.sqlite,.sqlite3" hidden />
  </section>
  <section id="importConfig" class="panel hidden">
    <div class="section-head"><h2>تحديد البيانات</h2><span id="sourceLabel" class="source-label"></span></div>
    <div id="sourceChooser" class="field hidden">
      <label id="sourceChooserLabel" for="sourceSelect">اسم الورقة أو الجدول</label>
      <select id="sourceSelect"></select>
    </div>
    <div class="fields-grid">
      <div class="field"><label for="phoneSelect">عمود رقم الهاتف</label><select id="phoneSelect"></select></div>
      <div class="field"><label for="messageSelect">عمود الرسائل</label><select id="messageSelect"></select></div>
    </div>
    <div class="actions">
      <button id="importData" class="btn primary" type="button">اعتماد البيانات</button>
      <button id="cancelImport" class="btn light" type="button">إلغاء</button>
    </div>
  </section>
  <section class="panel">
    <div class="section-head"><h2>الإرسال</h2><span id="progressState">جاهز</span></div>
    <div class="progress-label"><b id="progressCount">0 من 0</b><strong id="percent">0%</strong></div>
    <div class="progress"><span id="bar"></span></div>
    <div class="actions send-actions">
      <button id="start" class="btn primary" type="button" disabled>بدء الإرسال</button>
      <button id="pause" class="btn light" type="button" disabled>إيقاف مؤقت</button>
      <button id="cancel" class="btn danger" type="button" disabled>إلغاء الإرسال</button>
    </div>
  </section>
  <section class="panel messages-panel">
    <div class="section-head"><h2>الرسائل</h2><span id="shown">0 رسالة</span></div>
    <div class="search-wrap">
      <svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
      <input id="search" type="search" placeholder="بحث بالرقم أو الرسالة" />
    </div>
    <div class="table-frame"><div class="table-wrap">
      <table><thead><tr><th>رقم الهاتف</th><th>الرسالة</th><th>الحالة</th></tr></thead>
      <tbody id="rows"><tr><td colspan="3" class="empty">لا توجد رسائل</td></tr></tbody></table>
    </div></div>
  </section>
</main>
<section id="historyPage" class="hidden">
  <header class="topbar history-bar">
    <b class="bar-title">سجل الرسائل</b>
    <div class="history-actions">
      <button id="historyPdf" class="icon-btn pdf-icon" type="button" title="مشاركة PDF" aria-label="مشاركة PDF">
        <svg viewBox="0 0 24 24"><path d="M7 3h7l4 4v14H7zM14 3v5h5M9 13h6M9 17h6"/></svg><span>PDF</span>
      </button>
      <button id="historyBack" class="icon-btn" type="button" title="رجوع" aria-label="رجوع">
        <svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>
      </button>
    </div>
  </header>
  <main>
    <section class="panel history-filter-panel">
      <div class="search-wrap">
        <svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
        <input id="historySearch" type="search" placeholder="بحث بالرقم أو الرسالة" />
      </div>
      <div class="history-filter-row">
        <div class="field"><label for="historyFrom">من تاريخ</label><input id="historyFrom" type="date" lang="en" dir="ltr" /></div>
        <div class="field"><label for="historyTo">إلى تاريخ</label><input id="historyTo" type="date" lang="en" dir="ltr" /></div>
      </div>
    </section>
    <section class="panel history-table-panel"><div class="table-frame"><div class="table-wrap">
      <table><thead><tr><th>التاريخ</th><th>الوقت</th><th>رقم الهاتف</th><th>الرسالة</th></tr></thead>
      <tbody id="historyRows"><tr><td colspan="4" class="empty">لا يوجد سجل</td></tr></tbody></table>
    </div></div></section>
  </main>
</section>
<div id="settingsModal" class="modal settings-modal hidden">
  <section id="settingsSheet" class="dialog settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settingsTitle">
    <div id="settingsDragHandle" class="settings-sheet-handle" aria-label="اسحب لتوسيع الإعدادات أو إغلاقها">
      <span class="settings-sheet-grip"></span>
      <div class="section-head"><h2 id="settingsTitle">الإعدادات</h2></div>
    </div>
    <div class="settings-sheet-content">
      <div class="field"><label for="sim">شريحة الاتصال</label><select id="sim"><option value="-1">الشريحة الافتراضية</option></select><small id="simNote"></small></div>
      <label class="settings-option" for="showContactNames"><span>عرض أسماء جهات الاتصال</span><input id="showContactNames" type="checkbox" /></label>
      <button id="checkUpdate" class="btn update-button" type="button">البحث عن تحديث</button>
      <div id="apkDownloadProgress" class="apk-download-progress hidden" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <div class="apk-download-track"><span id="apkDownloadBar"></span></div>
        <span id="apkDownloadPercent">0%</span>
      </div>
      <p id="versionText" class="version-text">الإصدار : 1.0.1</p>
    </div>
  </section>
</div>
<div id="toast-root" class="toast-root" aria-live="polite"></div>
<div id="dialog-root" hidden></div>
`;

const norm = (value) => String(value ?? '').trim();
const todayLocal = () => { const d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
$('#historyFrom').value=todayLocal();
$('#historyTo').value=todayLocal();
const normalizePhone = (value) => String(value ?? '').replace(/[٠-٩۰-۹]/g,(digit)=>String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)%10)).replace(/\D/g,'').replace(/^00/,'');
function getContactName(phone) {
  return state.showContactNames ? (state.contactNames.get(normalizePhone(phone)) || '') : '';
}
function updateContactSearchLabels() {
  const placeholder=state.showContactNames?'بحث بالاسم أو الرقم أو الرسالة':'بحث بالرقم أو الرسالة';
  $('#search').placeholder=placeholder;
  $('#historySearch').placeholder=state.showContactNames?'بحث بالاسم أو الرقم أو الرسالة':'بحث بالرقم أو الرسالة';
}
async function loadContactNames() {
  if(!isAndroid)throw new Error('عرض أسماء جهات الاتصال متاح في تطبيق Android فقط.');
  const result=await Contacts.getContacts();
  const names=new Map();
  (result.contacts||[]).forEach((contact)=>{
    const number=normalizePhone(contact.number),name=norm(contact.name);
    if(number&&name&&!names.has(number))names.set(number,name);
  });
  state.contacts=result.contacts||[];
  state.contactNames=names;
}
const semverCompare = (a,b) => {
  const left=String(a||'0').split('.').map(Number), right=String(b||'0').split('.').map(Number);
  for(let i=0;i<Math.max(left.length,right.length);i++){const diff=(left[i]||0)-(right[i]||0);if(diff)return diff>0?1:-1;}
  return 0;
};
const setNotice = (message,type='info') => showToast(message,type);
const addOptions = (select,values) => {
  select.replaceChildren();
  values.forEach((value)=>select.add(new Option(String(value),String(value))));
};
const normalizedColumn = (value) => String(value).toLowerCase().replace(/[ _-]/g,'');
function findColumn(headers,patterns) {
  return headers.find((header)=>patterns.some((pattern)=>normalizedColumn(header)===pattern)) ||
    headers.find((header)=>patterns.some((pattern)=>normalizedColumn(header).includes(pattern))) || headers[0];
}
function optionalColumn(headers,patterns) {
  return headers.find((header)=>patterns.some((pattern)=>normalizedColumn(header).includes(pattern))) || '';
}
function setupColumns(headers) {
  if(!headers.length)throw new Error('لم يتم العثور على أعمدة في المصدر المحدد.');
  addOptions($('#phoneSelect'),headers);
  addOptions($('#messageSelect'),headers);
  $('#phoneSelect').value=findColumn(headers,['phone','mobile','number','phonenumber','mobilenumber','tel','رقمالهاتف','الهاتف','الجوال','رقم']);
  $('#messageSelect').value=findColumn(headers,['message','mess','sms','text','body','الرسالة','نصالرسالة']);
  $('#importConfig').classList.remove('hidden');
}
function tableRowsToObjects(result) {
  if(!result||!result.columns?.length)return [];
  return result.values.map((row)=>Object.fromEntries(result.columns.map((column,index)=>[column,row[index]??''])));
}
function selectedSourceRows() {
  if(state.sourceKind==='database') {
    const result=state.pendingSource.exec('SELECT * FROM "'+state.currentSource.replace(/"/g,'""')+'"');
    return tableRowsToObjects(result[0]);
  }
  const sheet=state.pendingSource.Sheets[state.currentSource];
  if(!sheet||!sheet['!ref'])return [];
  return XLSX.utils.sheet_to_json(sheet,{defval:'',raw:false});
}
function showSourceChooser(names,kind) {
  state.sourceNames=names;state.sourceKind=kind;
  $('#sourceChooserLabel').textContent=kind==='database'?'اسم الجدول':'اسم الورقة';
  if(names.length<=1) {
    $('#sourceChooser').classList.add('hidden');
    state.currentSource=names[0]||'';
    loadSelectedSource();
    return;
  }
  const preferredByName=names.find((name)=>/mess|message|sms|رسائل|رسالة/i.test(name));
  let preferred=preferredByName;
  if(!preferred) {
    preferred=names.find((name)=>{
      state.currentSource=name;
      const rows=selectedSourceRows();
      return rows.length&&optionalColumn(Object.keys(rows[0]),['message','mess','sms','text','body','رسالة']);
    });
  }
  preferred=preferred||names[0];
  addOptions($('#sourceSelect'),names);
  $('#sourceSelect').value=preferred;
  $('#sourceChooser').classList.remove('hidden');
  state.currentSource=preferred;
  loadSelectedSource();
}
function loadSelectedSource() {
  const raw=selectedSourceRows();
  if(!raw.length)throw new Error('الورقة أو الجدول المحدد فارغ.');
  state.pendingRows=raw;
  setupColumns(Object.keys(raw[0]));
  $('#sourceLabel').textContent=state.currentSource;
}
function base64ToBytes(base64) {
  const binary=atob(base64),bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
}
async function loadImportFile(fileName,bytes) {
  const extension=fileName.toLowerCase().split('.').pop();
  if(['db','sqlite','sqlite3'].includes(extension)) {
    const SQL=await initSqlJs({locateFile:()=>sqlWasmUrl});
    const db=new SQL.Database(bytes);
    const result=db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
    const tables=result[0]?.values.map((row)=>String(row[0]))||[];
    if(!tables.length)throw new Error('قاعدة البيانات لا تحتوي على جداول.');
    state.pendingSource=db;
    showSourceChooser(tables,'database');
    return;
  }
  if(!['csv','xls','xlsx'].includes(extension))throw new Error('نوع الملف غير مدعوم.');
  const workbook=XLSX.read(bytes,{type:'array',cellDates:false,dense:false});
  if(!workbook.SheetNames.length)throw new Error('ملف Excel لا يحتوي على أوراق عمل.');
  state.pendingSource=workbook;
  showSourceChooser(workbook.SheetNames,'spreadsheet');
}
async function chooseImportFile() {
  try {
    if(isAndroid) {
      const picked=await FilePicker.pickFile();
      if(!picked?.base64)return;
      await loadImportFile(picked.fileName||'import.db',base64ToBytes(picked.base64));
    } else $('#webFile').click();
  } catch(error) {
    if(error?.message!=='تم إلغاء اختيار الملف')setNotice(error.message||'تعذر فتح الملف.','error');
  }
}
$('#chooseFile').onclick=chooseImportFile;
$('#webFile').onchange=async(event)=>{
  const file=event.target.files?.[0];event.target.value='';
  if(!file)return;
  try{await loadImportFile(file.name,new Uint8Array(await file.arrayBuffer()));}
  catch(error){setNotice(error.message||'تعذر قراءة الملف.','error');}
};
$('#sourceSelect').onchange=()=>{
  try{state.currentSource=$('#sourceSelect').value;loadSelectedSource();}
  catch(error){setNotice(error.message,'error');}
};
$('#cancelImport').onclick=()=>{
  state.pendingSource=null;state.pendingRows=[];$('#importConfig').classList.add('hidden');
};
async function initDatabase() {
  if(!Capacitor.isNativePlatform())return;
  const sqlite=new SQLiteConnection(CapacitorSQLite);
  await sqlite.checkConnectionsConsistency();
  const connection=await sqlite.createConnection('wasel',false,'no-encryption',1,false);
  await connection.open();
  await connection.execute('CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT DEFAULT "",phone TEXT NOT NULL,message TEXT NOT NULL,status TEXT DEFAULT "pending",created_at INTEGER,sent_at INTEGER)');
  await connection.execute('CREATE TABLE IF NOT EXISTS campaigns(id INTEGER PRIMARY KEY AUTOINCREMENT,total INTEGER,sent INTEGER,failed INTEGER,created_at INTEGER)');
  state.db=connection;
}
async function persistImportedRows() {
  if(!state.db)return;
  await state.db.execute('DELETE FROM messages');
  for(const row of state.rows) {
    await state.db.run('INSERT INTO messages(name,phone,message,status,created_at) VALUES(?,?,?,?,?)',[row.name,row.phone,row.message,row.status,row.createdAt]);
    const result=await state.db.query('SELECT last_insert_rowid() AS id');
    row.dbId=result.values?.[0]?.[0]??null;
  }
  await state.db.run('INSERT INTO campaigns(total,sent,failed,created_at) VALUES(?,?,?,?)',[state.rows.length,0,0,Date.now()]);
}
$('#importData').onclick=async()=>{
  try {
    const phoneColumn=$('#phoneSelect').value,messageColumn=$('#messageSelect').value;
    const headers=Object.keys(state.pendingRows[0]||{});
    const nameColumn=optionalColumn(headers,['customername','customer','name','اسمالعميل','الاسم']);
    const rows=state.pendingRows.map((item)=>({
      name:nameColumn?norm(item[nameColumn]):'',phone:norm(item[phoneColumn]),
      message:norm(item[messageColumn]),status:'pending',createdAt:Date.now()
    })).filter((row)=>row.phone&&row.message);
    if(!rows.length)throw new Error('لم توجد سجلات تحتوي على رقم هاتف ورسالة. تحقق من الأعمدة المحددة.');
    state.rows=rows;state.sent=0;state.failed=0;state.paused=false;state.running=false;
    await persistImportedRows();
    updateHome();$('#importConfig').classList.add('hidden');
    setNotice('تم استيراد '+rows.length+' رسالة.','success');
  } catch(error){setNotice(error.message||'تعذر استيراد السجلات.','error');}
};

function updateHome() {
  const total=state.rows.length,done=state.sent+state.failed;
  const percent=total?Math.min(100,Math.floor(done/total*100)):0;
  $('#percent').textContent=percent+'%';$('#bar').style.width=percent+'%';
  $('#progressCount').textContent=done+' من '+total;$('#shown').textContent=total+' رسالة';
  $('#start').disabled=!total||state.running||(done>=total&&!state.paused);
  $('#start').textContent=state.paused?'استكمال الإرسال':'بدء الإرسال';
  $('#pause').disabled=!state.running;
  $('#cancel').disabled=!state.rows.length&&!state.running&&!state.paused;
  $('#cancel').textContent=state.running||state.paused?'إلغاء الإرسال':'إلغاء العملية';
  $('#progressState').textContent=state.running?'جارٍ الإرسال':state.paused?'متوقف مؤقتاً':done===total&&total?'اكتمل':'جاهز';
  renderRows();
}
function renderRows() {
  const query=norm($('#search').value).toLowerCase(),body=$('#rows');
  body.replaceChildren();
  const filtered=state.rows.filter((row)=>row.phone.toLowerCase().includes(query)||getContactName(row.phone).toLowerCase().includes(query)||row.message.toLowerCase().includes(query)).slice(0,500);
  if(!filtered.length) {
    const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=3;td.className='empty';td.textContent='لا توجد رسائل';tr.append(td);body.append(tr);return;
  }
  filtered.forEach((row)=>{
    const tr=document.createElement('tr');
    const phoneLabel=getContactName(row.phone)||row.phone;
    [phoneLabel,row.message,row.status==='sent'?'تم الإرسال':row.status==='failed'?'فشل':'في الانتظار'].forEach((value,index)=>{
      const td=document.createElement('td');td.textContent=value;if(index===2)td.className='state-'+row.status;tr.append(td);
    });
    body.append(tr);
  });
}
$('#search').oninput=renderRows;

async function refreshSims() {
  if(!isAndroid)return;
  try {
    const result=await BulkSms.listSims();
    $('#sim').replaceChildren(new Option('الشريحة الافتراضية','-1'));
    (result.sims||[]).forEach((sim)=>$('#sim').add(new Option(sim.displayName||('SIM '+(sim.slotIndex+1)),String(sim.subscriptionId))));
    state.simId=Number($('#sim').value);
  } catch {$('#simNote').textContent='سيتم استخدام الشريحة الافتراضية.';}
}
$('#sim').onchange=(event)=>{state.simId=Number(event.target.value);};

async function confirmAction(title,message,yesLabel='تأكيد') {
  return showDialog({type:'warning',title,message,actions:[{label:yesLabel,value:'confirm',type:'danger'},{label:'رجوع',value:'cancel',type:'info'}]});
}
async function startCampaign() {
  if(state.paused) {
    try{await BackgroundSms.resumeBackgroundQueue();state.paused=false;state.running=true;updateHome();setNotice('تم استكمال الإرسال.','success');}
    catch(error){setNotice(error.message||'تعذر استكمال الإرسال.','error');}
    return;
  }
  if(!state.rows.length)return;
  const choice=await confirmAction('تأكيد بدء الإرسال','سيتم بدء إرسال '+state.rows.length+' رسالة باستخدام شريحة الاتصال المحددة. هل تريد المتابعة؟','بدء الإرسال');
  if(choice!=='confirm')return;
  try {
    await BulkSms.requestSmsPermission();
    await BackgroundSms.startBackgroundQueue({rows:state.rows.map((row)=>({phone:row.phone,message:row.message})),subscriptionId:state.simId,delayMs:0});
    state.running=true;state.paused=false;state.queueStarted=true;state.reportShown=false;
    state.startedAt=Date.now();state.sent=0;state.failed=0;state.cancelRequested=false;
    state.rows.forEach((row)=>{row.status='pending';row.sentAt=0;});
    updateHome();setNotice('بدأ الإرسال في الخلفية.','success');
  } catch(error){state.running=false;updateHome();setNotice(error.message||'تعذر بدء الإرسال.','error');}
}
$('#start').onclick=startCampaign;
$('#pause').onclick=async()=>{
  try{await BackgroundSms.pauseBackgroundQueue();state.paused=true;state.running=false;updateHome();setNotice('تم إيقاف الإرسال مؤقتاً.','info');}
  catch(error){setNotice(error.message||'تعذر إيقاف الإرسال.','error');}
};
$('#cancel').onclick=async()=>{
  if(!state.running&&!state.paused) {
    if(!state.rows.length)return;
    const choice=await confirmAction('تأكيد إلغاء العملية','سيتم إلغاء إرسال الرسائل ومسح البيانات المستوردة. هل تريد المتابعة؟','إلغاء العملية');
    if(choice!=='confirm')return;
    await clearImportedData();
    setNotice('تم إلغاء العملية ومسح البيانات المستوردة.','success');
    return;
  }
  const choice=await confirmAction('تأكيد إلغاء الإرسال','سيتم إيقاف الحملة ومسح بيانات الملف المستورد بعد إيقاف الإرسال. هل تريد المتابعة؟','إلغاء الإرسال');
  if(choice!=='confirm')return;
  try{await BackgroundSms.cancelBackgroundQueue();state.cancelRequested=true;setNotice('جارٍ إلغاء الإرسال...','warning');}
  catch(error){setNotice(error.message||'تعذر إلغاء الإرسال.','error');}
};
async function updatePersistedStatus(row) {
  if(!state.db||!row.dbId)return;
  try{await state.db.run('UPDATE messages SET status=?,sent_at=? WHERE id=?',[row.status,row.status==='sent'?row.sentAt:null,row.dbId]);}
  catch(error){console.warn('تعذر تحديث حالة الرسالة',error);}
}
async function clearImportedData() {
  if(state.db){try{await state.db.execute('DELETE FROM messages');}catch(error){console.warn('تعذر مسح الرسائل المؤقتة',error);}}
  state.rows=[];state.sent=0;state.failed=0;state.paused=false;state.running=false;
  state.queueStarted=false;state.reportShown=false;state.cancelRequested=false;state.startedAt=0;
  state.pendingRows=[];state.pendingSource=null;updateHome();
}
// ينسّق التاريخ بصيغة اليوم/الشهر/السنة المستخدمة في عناوين تقارير PDF.
function formatPdfDate(value) {
  const match=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match?match[3]+'/'+match[2]+'/'+match[1]:String(value||'');
}
async function sharePdf(rows,title) {
  if(!rows.length){setNotice('لا توجد رسائل لمشاركتها.','warning');return;}
  if(!isAndroid){setNotice('مشاركة PDF متاحة من تطبيق Android.','warning');return;}
  try {
    await PdfShare.sharePdf({title,rows});
  } catch(error) {setNotice(error.message||'تعذرت مشاركة ملف PDF.','error');}
}
async function finishCampaign(result) {
  if(state.reportShown)return;
  state.reportShown=true;state.running=false;state.paused=false;
  state.sent=state.rows.filter((row)=>row.status==='sent').length;
  state.failed=state.rows.filter((row)=>row.status==='failed').length;
  updateHome();
  if(result==='cancelled') {
    await showDialog({type:'warning',title:'تم إلغاء الإرسال',message:'تم إيقاف الحملة. الرسائل المرسلة: '+state.sent+'، والفاشلة: '+state.failed+'.',actions:[{label:'إغلاق',value:'close'}]});
    await clearImportedData();return;
  }
  const choice=await showDialog({
    type:'success',title:'تقرير الإرسال',
    message:['إجمالي الرسائل: '+state.rows.length,'تم الإرسال: '+state.sent,'فشل الإرسال: '+state.failed].join('\n'),
    actions:[{label:'مشاركة PDF',value:'share',type:'success'},{label:'إلغاء',value:'close',type:'info'}]
  });
  if(choice==='share') {
    const sentRows=state.rows.filter((row)=>row.status==='sent').map((row)=>({
      phone:row.phone,message:row.message,date:new Date(row.sentAt||Date.now()).toLocaleDateString('en-GB'),
      time:new Date(row.sentAt||Date.now()).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',hour12:false})
    }));
    const reportDate=new Date(state.startedAt||Date.now()).toLocaleDateString('en-GB');
    await sharePdf(sentRows,'تقرير الرسائل المرسلة بتاريخ '+reportDate);
  }
  await clearImportedData();
}
async function pollQueueStatus() {
  if(!isAndroid||!state.queueStarted||state.reportShown)return;
  try {
    const result=await BackgroundSms.getQueueStatus();
    const statuses=Array.isArray(result.statuses)?result.statuses:[];
    statuses.forEach((status,index)=>{
      const row=state.rows[index];if(!row)return;
      if((status==='sent'||status==='failed')&&row.status!==status) {
        row.status=status;if(status==='sent')row.sentAt=Date.now();
        updatePersistedStatus(row);
      }
    });
    state.sent=Number(result.sent)||state.rows.filter((row)=>row.status==='sent').length;
    state.failed=Number(result.failed)||state.rows.filter((row)=>row.status==='failed').length;
    state.paused=!!result.paused&&!result.finished;
    state.running=!result.finished&&!state.paused&&!result.cancelled;
    updateHome();
    if(result.finished)await finishCampaign(result.cancelled||state.cancelRequested?'cancelled':'finished');
  } catch(error){console.warn('تعذر قراءة حالة الإرسال',error);}
}

async function loadHistory() {
  if(!isAndroid){$('#historyRows').innerHTML='<tr><td colspan="4" class="empty">سجل الرسائل متاح في تطبيق Android.</td></tr>';return;}
  try{const result=await BackgroundSms.getSentHistory();state.history=result.rows||[];renderHistory();}
  catch{$('#historyRows').innerHTML='<tr><td colspan="4" class="empty">تعذر قراءة السجل.</td></tr>';}
}
function filteredHistory() {
  const query=norm($('#historySearch').value).toLowerCase(),from=$('#historyFrom').value,to=$('#historyTo').value;
  return state.history.filter((row)=>{
    const date=new Date(Number(row.sent_at||0));
    const day=Number.isNaN(date.getTime())?'':date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
    return (!query||String(row.phone).toLowerCase().includes(query)||getContactName(row.phone).toLowerCase().includes(query)||String(row.message).toLowerCase().includes(query))&&(!from||day>=from)&&(!to||day<=to);
  });
}
function renderHistory() {
  const body=$('#historyRows');body.replaceChildren();const rows=filteredHistory();
  if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=4;td.className='empty';td.textContent='لا توجد رسائل مرسلة';tr.append(td);body.append(tr);return;}
  rows.forEach((row)=>{
    const date=new Date(Number(row.sent_at)),tr=document.createElement('tr');
    [date.toLocaleDateString('en-GB'),date.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',hour12:false}),getContactName(row.phone)||row.phone,row.message]
      .forEach((value,index)=>{const td=document.createElement('td');td.textContent=value;td.className=['history-date','history-time','history-phone','history-message'][index];tr.append(td);});
    body.append(tr);
  });
}
$('#historyOpen').onclick=async()=>{$('#homePage').classList.add('hidden');$('#homeBar').classList.add('hidden');$('#historyPage').classList.remove('hidden');await loadHistory();};
$('#historyBack').onclick=()=>{$('#historyPage').classList.add('hidden');$('#homePage').classList.remove('hidden');$('#homeBar').classList.remove('hidden');};
['historySearch','historyFrom','historyTo'].forEach((id)=>$('#'+id).addEventListener('input',renderHistory));
$('#historyPdf').onclick=()=>{
  const rows=filteredHistory().map((row)=>{
    const date=new Date(Number(row.sent_at));
    return {phone:getContactName(row.phone)||row.phone,message:row.message,date:date.toLocaleDateString('en-GB'),time:date.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',hour12:false})};
  });
  const fromDate=formatPdfDate($('#historyFrom').value),toDate=formatPdfDate($('#historyTo').value);
  return sharePdf(rows,'سجل الرسائل من تاريخ '+fromDate+' الى تاريخ '+toDate);
};

let settingsBackListener = null;
let settingsExpanded = false;
let settingsDragStartY = 0;
let settingsDragDelta = 0;
let settingsDragging = false;

function closeSettings() {
  const modal = $('#settingsModal');
  const sheet = $('#settingsSheet');
  modal.classList.add('hidden');
  modal.classList.remove('is-open');
  sheet.classList.remove('expanded', 'dragging');
  sheet.style.transform = '';
  settingsExpanded = false;
  if (settingsBackListener) {
    const listener = settingsBackListener;
    settingsBackListener = null;
    listener.then((handle) => handle.remove()).catch(() => {});
  }
}

$('#settingsOpen').onclick=()=>{
  const modal = $('#settingsModal');
  const sheet = $('#settingsSheet');
  modal.classList.remove('hidden');
  modal.classList.add('is-open');
  sheet.classList.remove('expanded');
  sheet.style.transform = '';
  settingsExpanded = false;
  if (isAndroid) settingsBackListener = App.addListener('backButton', closeSettings);
};

const settingsDragHandle = $('#settingsDragHandle');
const settingsSheet = $('#settingsSheet');
settingsDragHandle.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  settingsDragging = true;
  settingsDragStartY = event.clientY;
  settingsDragDelta = 0;
  settingsSheet.classList.add('dragging');
  settingsDragHandle.setPointerCapture(event.pointerId);
});
settingsDragHandle.addEventListener('pointermove', (event) => {
  if (!settingsDragging) return;
  settingsDragDelta = event.clientY - settingsDragStartY;
  settingsSheet.style.transform = 'translateY(' + Math.max(-120, settingsDragDelta) + 'px)';
});
function finishSettingsDrag() {
  if (!settingsDragging) return;
  settingsDragging = false;
  settingsSheet.classList.remove('dragging');
  settingsSheet.style.transform = '';
  if (settingsExpanded && settingsDragDelta > 190) {
    closeSettings();
  } else if (settingsExpanded && settingsDragDelta > 55) {
    settingsExpanded = false;
    settingsSheet.classList.remove('expanded');
  } else if (!settingsExpanded && settingsDragDelta > 75) {
    closeSettings();
  } else if (settingsDragDelta < -45) {
    settingsExpanded = true;
    settingsSheet.classList.add('expanded');
  }
  settingsDragDelta = 0;
}
settingsDragHandle.addEventListener('pointerup', finishSettingsDrag);
settingsDragHandle.addEventListener('pointercancel', finishSettingsDrag);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('#settingsModal').classList.contains('hidden')) closeSettings();
});
$('#showContactNames').checked=state.showContactNames;
updateContactSearchLabels();
$('#showContactNames').onchange=async(event)=>{
  if(!event.target.checked) {
    state.showContactNames=false;
    state.contacts=[];state.contactNames=new Map();
    localStorage.setItem('wasel_show_contact_names','false');
    updateContactSearchLabels();renderRows();renderHistory();
    return;
  }
  try {
    await loadContactNames();
    state.showContactNames=true;
    localStorage.setItem('wasel_show_contact_names','true');
    updateContactSearchLabels();renderRows();renderHistory();
  } catch(error) {
    event.target.checked=false;
    state.showContactNames=false;
    localStorage.setItem('wasel_show_contact_names','false');
    updateContactSearchLabels();
    setNotice(error.message||'تعذر قراءة جهات الاتصال.','error');
  }
};
$('#settingsModal').addEventListener('click',(event)=>{if(event.target.id==='settingsModal')event.preventDefault();});

async function fetchJson(url) {
  const response=await fetch(url+'?t='+Date.now(),{cache:'no-store'});
  if(!response.ok)throw new Error('تعذر الاتصال بخدمة التحديث.');
  return response.json();
}

let apkProgressListener = null;
function renderUpdateControl() {
  const button=$('#checkUpdate'),progress=$('#apkDownloadProgress');
  if(state.downloadingApk) { button.disabled=true;button.textContent='جارٍ تنزيل التحديث...';progress.classList.remove('hidden');return; }
  progress.classList.add('hidden');
  if(state.installingApk) { button.disabled=true;button.textContent='جارٍ فتح التثبيت...';return; }
  button.disabled=false;button.textContent=state.downloadedApk?.available?'تطبيق التحديث':'البحث عن تحديث';
}

async function refreshDownloadedApk() {
  try {
    const cleanup=await ApkUpdater.cleanupInstalledApk();
    state.downloadedApk=await ApkUpdater.getDownloadedApk();
    if(cleanup?.deleted) { state.installingApk=false;setNotice('تم تثبيت التحديث بنجاح.','success'); }
    else state.installingApk=false;
  } catch(error) { console.warn('تعذر التحقق من ملف التحديث المحمّل',error);state.downloadedApk=null;state.installingApk=false; }
  renderUpdateControl();
}

async function installDownloadedApk() {
  if(!state.downloadedApk?.available)return;
  try {
    const result=await ApkUpdater.installApk();
    if(result?.permissionRequired) { setNotice('اسمح للتطبيق بتثبيت التطبيقات من إعدادات Android، ثم اضغط «تطبيق التحديث» مرة أخرى.','warning');return; }
    state.installingApk=true;renderUpdateControl();setNotice('أكمل تثبيت التحديث من نافذة Android.','info');
  } catch(error) { state.installingApk=false;renderUpdateControl();setNotice(error.message||'تعذر فتح مثبت التحديث.','error'); }
}

async function downloadApkUpdate(asset,version,versionCode) {
  state.downloadingApk=true;$('#apkDownloadBar').style.width='0%';$('#apkDownloadPercent').textContent='0%';$('#apkDownloadProgress').setAttribute('aria-valuenow','0');renderUpdateControl();
  try {
    if(!apkProgressListener) apkProgressListener=await ApkUpdater.addListener('downloadProgress',(progress)=>{
      const percent=Math.max(0,Math.min(100,Number(progress.percent)||0));
      $('#apkDownloadBar').style.width=percent+'%';$('#apkDownloadPercent').textContent=percent+'%';$('#apkDownloadProgress').setAttribute('aria-valuenow',String(percent));
    });
    await ApkUpdater.downloadApk({url:asset.downloadUrl,sha256:asset.sha256,fileName:asset.fileName,version,versionCode});
    state.downloadedApk=await ApkUpdater.getDownloadedApk();
    if(!state.downloadedApk?.available)throw new Error('اكتمل التنزيل لكن لم يتم العثور على ملف APK.');
    setNotice('اكتمل تنزيل التحديث. اضغط «تطبيق التحديث» لبدء التثبيت.','success');
  } catch(error) { state.downloadedApk=null;setNotice(error.message||'تعذر تنزيل ملف التحديث.','error'); }
  finally { state.downloadingApk=false;renderUpdateControl(); }
}

async function checkUpdates() {
  if(!isAndroid){setNotice('تحديثات التطبيق متاحة من Android فقط.','warning');return;}
  const button=$('#checkUpdate');button.disabled=true;button.textContent='جارٍ البحث عن تحديث...';
  try {
    const [appInfo,apkManifest]=await Promise.all([App.getInfo(),fetchJson('https://raw.githubusercontent.com/husamalaql/Sms/main/apk-update-manifest.json')]);
    const asset=apkManifest.assets?.find((item)=>item.abi==='arm64-v8a');
    if(!asset?.downloadUrl||!asset?.sha256||!asset?.fileName)throw new Error('بيانات ملف APK غير مكتملة.');
    const installedBuild=Number.parseInt(appInfo.build,10),targetBuild=Number(apkManifest.versionCode);
    if(!Number.isSafeInteger(targetBuild)||targetBuild<1)throw new Error('رقم بناء التحديث غير صالح.');
    const updateAvailable=Number.isFinite(installedBuild)?targetBuild>installedBuild:semverCompare(apkManifest.version,appInfo.version)>0;
    if(updateAvailable) {
      const choice=await showDialog({type:'warning',title:'يتوفر تحديث للتطبيق',message:['الإصدار الحالي: '+appInfo.version,'الإصدار الجديد: '+apkManifest.version,'سيتم تنزيل ملف APK داخل التطبيق.'].join('\n'),actions:[{label:'تنزيل التحديث',value:'download',type:'success'},{label:'إلغاء',value:'close'}]});
      if(choice==='download')await downloadApkUpdate(asset,apkManifest.version,targetBuild);
      return;
    }
    setNotice('هذا آخر تحديث.','success');
  } catch(error) { setNotice(error.message||'تعذر التحقق من التحديث.','error'); }
  finally { if(!state.downloadingApk&&!state.installingApk)renderUpdateControl(); }
}

$('#checkUpdate').onclick=async()=>{
  if(state.downloadedApk?.available) { await installDownloadedApk();return; }
  const choice=await confirmAction('البحث عن تحديث','سيتم الاتصال بمستودع التطبيق للتحقق من وجود إصدار أحدث.','متابعة');
  if(choice==='confirm')await checkUpdates();
};

async function updateVersionLabel() {
  try { const appInfo=await App.getInfo();$('#versionText').textContent='الإصدار : '+(appInfo.version||'1.0.1'); }
  catch { $('#versionText').textContent='الإصدار : 1.0.1'; }
}
async function bootstrap() {
  if(isAndroid) {
    await initDatabase();await refreshSims();await refreshDownloadedApk();await updateVersionLabel();
    App.addListener('appStateChange',async({isActive})=>{
      if(isActive) { await refreshDownloadedApk();await updateVersionLabel(); }
    });
  }
  if(state.showContactNames) {
    try { await loadContactNames(); }
    catch(error) {
      state.showContactNames=false;
      localStorage.setItem('wasel_show_contact_names','false');
      $('#showContactNames').checked=false;
      setNotice(error.message||'تعذر قراءة جهات الاتصال.','warning');
    }
  }
  updateContactSearchLabels();
  updateHome();
}
bootstrap().catch((error)=>setNotice('تعذر تهيئة التطبيق: '+error.message,'error'));
if(isAndroid)window.setInterval(pollQueueStatus,1200);
