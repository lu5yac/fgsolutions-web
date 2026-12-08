const APP_TITLE = 'FG Control de Obras';

/**
 * FG SOLUTIONS | CONTROL DE OBRAS
 * Validaciones centrales y bloqueo de concurrencia.
 */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle(APP_TITLE)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function setup_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('DB_ID');
  let ss;

  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create('FG Solutions - Base Control de Obras');
    props.setProperty('DB_ID', ss.getId());
  }

  ensureSheet_(ss, 'Personal', ['ID','Nombre','Categoria','DNI','Estado','Creado']);
  ensureSheet_(ss, 'Obras', ['ID','Nombre','Ubicacion','Cliente','Estado','Creado']);
  ensureSheet_(ss, 'Asistencia', ['ID','Fecha','EmpleadoID','Empleado','ObraID','Obra','Estado','Entrada','Salida','PausaMin','Horas','Observaciones','Responsable','Creado']);
  ensureSheet_(ss, 'Auditoria', ['FechaHora','Usuario','Accion','Tipo','RegistroID','Resumen','Antes','Despues']);
  ensureSheet_(ss, 'Auditoria', ['FechaHora','Usuario','Accion','Tipo','RegistroID','Resumen','Antes','Despues']);

  return {ok:true, spreadsheetUrl:ss.getUrl(), message:'Base de datos lista.'};
}

function getData_() {
  const ss = getDb_();
  return {
    employees: readObjects_(ss.getSheetByName('Personal')),
    works: readObjects_(ss.getSheetByName('Obras')),
    attendance: readObjects_(ss.getSheetByName('Asistencia')),
    spreadsheetUrl: ss.getUrl()
  };
}

function saveEmployee_(item) {
  item = item || {};
  withScriptLock_(function () {
    const ss = getDb_(), sh = ss.getSheetByName('Personal');
    const name = cleanText_(item.name), dni = normalizeDni_(item.dni);
    if (!name) throw new Error('Ingresá el nombre del empleado.');
    const rows = readObjects_(sh), id = cleanText_(item.id) || Utilities.getUuid();
    const duplicate = rows.find(function (x) {
      if (String(x.ID) === id) return false;
      const existingDni = normalizeDni_(x.DNI);
      if (dni) return existingDni && existingDni === dni;
      return normalizeName_(x.Nombre) === normalizeName_(name);
    });
    if (duplicate) throw new Error(dni
      ? 'Ya existe un empleado registrado con ese DNI: ' + duplicate.Nombre + '.'
      : 'Ya existe un empleado registrado con ese nombre.');
    const existing = rows.find(function (x) { return String(x.ID) === id; });
    const before = existing ? auditSnapshot_(existing) : '';
    const created = existing ? existing.Creado : new Date();
    const values = [id, name, cleanText_(item.category), dni, item.status || 'Activo', created];
    if (existing) sh.getRange(existing._row, 1, 1, 6).setValues([values]); else sh.appendRow(values);
    const after = {ID:id, Nombre:name, Categoria:cleanText_(item.category), DNI:dni, Estado:item.status || 'Activo', Creado:created};
    appendAudit_(ss, existing ? 'MODIFICACIÓN' : 'ALTA', 'Personal', id, name, before, after);
  });
  return getData_();
}

function saveWork_(item) {
  item = item || {};
  withScriptLock_(function () {
    const ss = getDb_(), sh = ss.getSheetByName('Obras');
    const name = cleanText_(item.name);
    if (!name) throw new Error('Ingresá el nombre de la obra.');
    const rows = readObjects_(sh), id = cleanText_(item.id) || Utilities.getUuid();
    const duplicate = rows.find(function (x) { return String(x.ID) !== id && normalizeName_(x.Nombre) === normalizeName_(name); });
    if (duplicate) throw new Error('Ya existe una obra con ese nombre: "' + duplicate.Nombre + '".');
    const existing = rows.find(function (x) { return String(x.ID) === id; });
    const before = existing ? auditSnapshot_(existing) : '';
    const created = existing ? existing.Creado : new Date();
    const values = [id, name, cleanText_(item.location), cleanText_(item.client), item.status || 'Activa', created];
    if (existing) sh.getRange(existing._row, 1, 1, 6).setValues([values]); else sh.appendRow(values);
    const after = {ID:id, Nombre:name, Ubicacion:cleanText_(item.location), Cliente:cleanText_(item.client), Estado:item.status || 'Activa', Creado:created};
    appendAudit_(ss, existing ? 'MODIFICACIÓN' : 'ALTA', 'Obras', id, name, before, after);
  });
  return getData_();
}

function saveAttendance_(item) {
  item = item || {};
  withScriptLock_(function () {
    const ss = getDb_(), sh = ss.getSheetByName('Asistencia');
    if (!item.date || !item.employeeId || !item.workId || !item.status) throw new Error('Completá fecha, empleado, obra y estado.');
    const date = normalizeDate_(item.date);
    if (!date) throw new Error('La fecha ingresada no es válida.');
    const id = cleanText_(item.id) || Utilities.getUuid();
    const rows = readObjects_(sh);
    const duplicate = rows.find(function (x) { return String(x.ID) !== id && String(x.EmpleadoID) === String(item.employeeId) && normalizeDate_(x.Fecha) === date; });
    if (duplicate) throw new Error('Este empleado ya tiene una asistencia cargada para el ' + formatDateForMessage_(date) + '. No se permite más de un registro por empleado y día, aunque sea en otra obra.');
    const emp = readObjects_(ss.getSheetByName('Personal')).find(function (x) { return String(x.ID) === String(item.employeeId); });
    const work = readObjects_(ss.getSheetByName('Obras')).find(function (x) { return String(x.ID) === String(item.workId); });
    if (!emp) throw new Error('El empleado seleccionado no existe. Actualizá la pantalla e intentá nuevamente.');
    if (!work) throw new Error('La obra seleccionada no existe. Actualizá la pantalla e intentá nuevamente.');
    if (emp.Estado !== 'Activo') throw new Error('No se pueden cargar asistencias para un empleado inactivo.');
    if (work.Estado !== 'Activa') throw new Error('No se pueden cargar asistencias en una obra que no está activa.');
    const breakMin = Number(item.breakMin || 0);
    if (!Number.isFinite(breakMin) || breakMin < 0) throw new Error('La pausa debe ser un número igual o mayor que cero.');
    let hours = '';
    if (item.status === 'Trabajó') {
      if (!item.start || !item.end) throw new Error('Para el estado "Trabajó", completá hora de entrada y salida.');
      const a = parseTime_(item.start), b = parseTime_(item.end);
      if (a === null || b === null) throw new Error('Ingresá horarios válidos.');
      let mins = b - a; if (mins < 0) mins += 1440;
      if (mins === 0) throw new Error('La hora de entrada y salida no pueden ser iguales.');
      if (breakMin >= mins) throw new Error('La pausa debe ser menor a la duración del turno.');
      hours = Math.round((mins - breakMin) / 60 * 100) / 100;
    }
    const existing = rows.find(function (x) { return String(x.ID) === id; });
    const before = existing ? auditSnapshot_(existing) : '';
    const created = existing ? existing.Creado : new Date();
    const values = [id, date, item.employeeId, emp.Nombre, item.workId, work.Nombre, item.status,
      item.status === 'Trabajó' ? item.start : '', item.status === 'Trabajó' ? item.end : '', breakMin, hours,
      cleanText_(item.notes), cleanText_(item.responsible), created];
    if (existing) sh.getRange(existing._row, 1, 1, 14).setValues([values]); else sh.appendRow(values);
    const after = {ID:id, Fecha:date, EmpleadoID:item.employeeId, Empleado:emp.Nombre, ObraID:item.workId, Obra:work.Nombre,
      Estado:item.status, Entrada:values[7], Salida:values[8], PausaMin:breakMin, Horas:hours,
      Observaciones:cleanText_(item.notes), Responsable:cleanText_(item.responsible), Creado:created};
    appendAudit_(ss, existing ? 'MODIFICACIÓN' : 'ALTA', 'Asistencia', id, emp.Nombre + ' · ' + date, before, after);
  });
  // La lectura completa se hace DESPUÉS de liberar el bloqueo: evita mantener
  // bloqueadas las demás cargas mientras se devuelve toda la información.
  return getData_();
}

function deleteRecord_(type, id) {
  withScriptLock_(function () {
    const map = {employee:'Personal', work:'Obras', attendance:'Asistencia'};
    const sheetName = map[type];
    if (!sheetName) throw new Error('Tipo de registro inválido.');
    const ss = getDb_(), sh = ss.getSheetByName(sheetName);
    const found = readObjects_(sh).find(function (x) { return String(x.ID) === String(id); });
    if (found) {
      const snapshot = auditSnapshot_(found);
      const label = found.Nombre || found.Empleado || found.ID;
      appendAudit_(ss, 'BAJA', sheetName, found.ID, String(label), snapshot, '');
      sh.deleteRow(found._row);
    }
  });
  return getData_();
}

function getAuditData_() {
  const sh = getDb_().getSheetByName('Auditoria');
  const rows = readAuditRows_(sh);
  return rows.slice(-300).reverse();
}


/* ================================================================
   FG SOLUTIONS PLATFORM | AUTENTICACION Y MULTIEMPRESA
   Ejecutar initializePlatform_() UNA VEZ, con las propiedades temporales configuradas por el propietario.
   desde el editor de Apps Script, con la cuenta propietaria.
   ================================================================ */
/** Función pública para ejecutar la inicialización desde el editor de Apps Script. */
function inicializarPlataforma() {
  return initializePlatform_();
}

function initializePlatform_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('PLATFORM_DB_ID')) throw new Error('La plataforma ya fue inicializada. No ejecutes la inicialización nuevamente.');
  const adminEmail = String(props.getProperty('INITIAL_ADMIN_EMAIL') || '').trim().toLowerCase();
  const adminPassword = String(props.getProperty('INITIAL_ADMIN_PASSWORD') || '');
  const companyName = String(props.getProperty('INITIAL_COMPANY_NAME') || 'FG Solutions').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) throw new Error('Antes de ejecutar, configurá INITIAL_ADMIN_EMAIL en Propiedades del script.');
  if (adminPassword.length < 14) throw new Error('INITIAL_ADMIN_PASSWORD debe tener al menos 14 caracteres.');
  const oldId = props.getProperty('DB_ID');
  let tenant;
  if (oldId) {
    tenant = SpreadsheetApp.openById(oldId); // conserva todos los datos históricos existentes
  } else {
    tenant = SpreadsheetApp.create('FG Solutions - Control de Obras - Empresa principal');
    props.setProperty('DB_ID', tenant.getId());
  }
  ensureTenantSheets_(tenant);
  const central = SpreadsheetApp.create('FG Solutions - Administración de Plataforma');
  const companies = central.getSheets()[0]; companies.setName('Empresas');
  companies.appendRow(['EmpresaID','Nombre','SpreadsheetID','Estado','Creado']);
  const users = central.insertSheet('Usuarios');
  users.appendRow(['UsuarioID','Email','Nombre','Salt','PasswordHash','Rol','EmpresaID','Estado','Creado']);
  const companyId = Utilities.getUuid();
  companies.appendRow([companyId, String(companyName || 'FG Solutions').trim(), tenant.getId(), 'Activa', new Date()]);
  const salt = Utilities.getUuid() + Utilities.getUuid();
  users.appendRow([Utilities.getUuid(), adminEmail, 'Administrador FG', salt, passwordHash_(adminPassword, salt), 'SUPERADMIN', companyId, 'Activo', new Date()]);
  [companies, users].forEach(sh => { sh.setFrozenRows(1); sh.getRange(1,1,1,sh.getLastColumn()).setFontWeight('bold').setBackground('#0A1628').setFontColor('#FFFFFF'); });
  props.setProperty('PLATFORM_DB_ID', central.getId());
  props.deleteProperty('DB_ID'); // desde ahora solo se usa el tenant resuelto por sesión
  props.deleteProperty('INITIAL_ADMIN_EMAIL');
  props.deleteProperty('INITIAL_ADMIN_PASSWORD');
  props.deleteProperty('INITIAL_COMPANY_NAME');
  return {ok:true, admin:adminEmail, platformUrl:central.getUrl(), tenantUrl:tenant.getUrl(), message:'Plataforma inicializada. Los datos existentes se conservaron.'};
}
function login(email, password) {
  email = String(email || '').trim().toLowerCase();
  const cache = CacheService.getScriptCache();
  const attemptKey = 'FGLOGIN_' + Utilities.base64EncodeWebSafe(email).slice(0, 80);
  const attempts = Number(cache.get(attemptKey) || 0);
  if (attempts >= 6) throw new Error('Demasiados intentos. Esperá 15 minutos antes de volver a ingresar.');
  const sh = platformSheet_('Usuarios');
  const rows = sh.getDataRange().getValues();
  const row = rows.slice(1).find(r => String(r[1]).toLowerCase() === email && r[7] === 'Activo');
  if (!row || passwordHash_(String(password || ''), row[3]) !== row[4]) {
    cache.put(attemptKey, String(attempts + 1), 900);
    throw new Error('Correo o contraseña incorrectos.');
  }
  cache.remove(attemptKey);
  const token = Utilities.getUuid() + Utilities.getUuid();
  const session = {userId:row[0], email:row[1], name:row[2], role:row[5], companyId:row[6]};
  CacheService.getScriptCache().put('FGSESSION_' + token, JSON.stringify(session), 21600);
  return {token:token, user:{email:session.email,name:session.name,role:session.role}, companies:session.role === 'SUPERADMIN' ? listCompanies_() : []};
}
function logout(token) { if (token) CacheService.getScriptCache().remove('FGSESSION_' + token); return {ok:true}; }
function getSession(token) { const s = requireSession_(token); return {user:{email:s.email,name:s.name,role:s.role}, companyId:s.companyId, companies:s.role==='SUPERADMIN'?listCompanies_():[]}; }
function apiSelectCompany(token, companyId) { const s=requireSession_(token); if(s.role!=='SUPERADMIN') throw new Error('Solo el administrador FG puede cambiar de empresa.'); const row=platformSheet_('Empresas').getDataRange().getValues().slice(1).find(r=>r[0]===companyId && r[3]==='Activa'); if(!row) throw new Error('Empresa no encontrada o inactiva.'); const next=Utilities.getUuid()+Utilities.getUuid(); s.companyId=companyId; CacheService.getScriptCache().put('FGSESSION_'+next,JSON.stringify(s),21600); CacheService.getScriptCache().remove('FGSESSION_'+token); return {token:next,companyName:row[1]}; }
function apiListCompanies(token) { const s=requireSession_(token); if(s.role!=='SUPERADMIN') throw new Error('Sin permiso.'); return listCompanies_(); }
function requireSession_(token) {
  const raw = CacheService.getScriptCache().get('FGSESSION_' + String(token || ''));
  if (!raw) throw new Error('La sesión venció. Ingresá nuevamente.');
  const s = JSON.parse(raw);
  const u = platformSheet_('Usuarios').getDataRange().getValues().slice(1).find(r => r[0] === s.userId && r[7] === 'Activo');
  if (!u) throw new Error('El usuario está deshabilitado.');
  return s;
}
function passwordHash_(password, salt) {
  let value = String(salt) + String(password);
  for (let i=0;i<12000;i++) value = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8));
  return value;
}
function platformDb_() {
  const id = PropertiesService.getScriptProperties().getProperty('PLATFORM_DB_ID');
  if (!id) throw new Error('La plataforma no está inicializada. Ejecutá initializePlatform_ desde el editor de Apps Script.');
  return SpreadsheetApp.openById(id);
}
function platformSheet_(name) { const sh = platformDb_().getSheetByName(name); if (!sh) throw new Error('Falta la hoja central ' + name); return sh; }
function listCompanies_() { return platformSheet_('Empresas').getDataRange().getValues().slice(1).filter(r=>r[3]==='Activa').map(r=>({id:r[0],name:r[1]})); }
function tenantIdFor_(session) { return session.role === 'SUPERADMIN' ? session.companyId : session.companyId; }
function tenantDbId_(session) {
  const row = platformSheet_('Empresas').getDataRange().getValues().slice(1).find(r=>r[0]===tenantIdFor_(session) && r[3]==='Activa');
  if (!row) throw new Error('La empresa asociada no está activa.');
  return row[2];
}
function ensureTenantSheets_(ss) {
  ensureSheet_(ss,'Personal',['ID','Nombre','Categoria','DNI','Estado','Creado']);
  ensureSheet_(ss,'Obras',['ID','Nombre','Ubicacion','Cliente','Estado','Creado']);
  ensureSheet_(ss,'Asistencia',['ID','Fecha','EmpleadoID','Empleado','ObraID','Obra','Estado','Entrada','Salida','PausaMin','Horas','Observaciones','Responsable','Creado']);
  ensureSheet_(ss,'Auditoria',['FechaHora','Usuario','Accion','Tipo','RegistroID','Resumen','Antes','Despues']);
}
function withTenant_(token, fn) {
  const session = requireSession_(token);
  ACTIVE_DB_ID_ = tenantDbId_(session);
  try { return fn(session); } finally { ACTIVE_DB_ID_ = null; }
}
// API pública: todas las operaciones de datos requieren token válido.
function apiGetData(token) { return withTenant_(token, ()=>getData_()); }
function apiSaveEmployee(token,item) { return withTenant_(token, s=>{ if(s.role==='CONSULTA') throw new Error('Tu perfil solo permite consultar.'); return saveEmployee_(item); }); }
function apiSaveWork(token,item) { return withTenant_(token, s=>{ if(s.role==='CONSULTA') throw new Error('Tu perfil solo permite consultar.'); return saveWork_(item); }); }
function apiSaveAttendance(token,item) { return withTenant_(token, s=>{ if(s.role==='CONSULTA') throw new Error('Tu perfil solo permite consultar.'); return saveAttendance_(item); }); }
function apiDeleteRecord(token,item) { return withTenant_(token, s=>{ if(s.role==='CONSULTA') throw new Error('Tu perfil solo permite consultar.'); return deleteRecord_(item.type,item.id); }); }
function apiGetAuditData(token) { return withTenant_(token, ()=>getAuditData_()); }
function ensureUserDniColumn_(sh) {
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  let index = headers.findIndex(h => String(h).trim().toUpperCase() === 'DNI');
  if (index < 0) {
    index = lastCol;
    sh.getRange(1, index + 1).setValue('DNI');
    sh.getRange(1, index + 1).setFontWeight('bold').setBackground('#0A1628').setFontColor('#FFFFFF');
  }
  return index;
}
function apiCreateUser(token, data) {
  const s=requireSession_(token);
  if(s.role!=='SUPERADMIN' && s.role!=='ADMIN_EMPRESA') throw new Error('No tenés permiso para crear usuarios.');
  data=data||{};
  const name=String(data.name||'').trim();
  const email=String(data.email||'').trim().toLowerCase();
  const dni=String(data.dni||'').replace(/\D/g,'');
  const password=String(data.password||'');
  if(!name) throw new Error('Ingresá el nombre y apellido del usuario.');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Correo inválido.');
  if(!/^\d{7,8}$/.test(dni)) throw new Error('Ingresá un DNI válido de 7 u 8 números.');
  if(password.length<14) throw new Error('La contraseña debe tener al menos 14 caracteres.');
  const role = s.role==='SUPERADMIN' ? (data.role||'ADMIN_EMPRESA') : (data.role==='CONSULTA'?'CONSULTA':'OPERADOR');
  if(!['ADMIN_EMPRESA','OPERADOR','CONSULTA'].includes(role)) throw new Error('Rol inválido.');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh=platformSheet_('Usuarios');
    const dniCol=ensureUserDniColumn_(sh);
    const rows=sh.getDataRange().getValues().slice(1);
    if(rows.some(r=>String(r[1]||'').trim().toLowerCase()===email)) throw new Error('Ese correo ya está registrado, incluso si la cuenta está inactiva.');
    if(rows.some(r=>String(r[dniCol]||'').replace(/\D/g,'')===dni)) throw new Error('Ese DNI ya está registrado en otro usuario.');
    const salt=Utilities.getUuid()+Utilities.getUuid();
    const row=[Utilities.getUuid(),email,name,salt,passwordHash_(password,salt),role,s.companyId,'Activo',new Date()];
    while(row.length<dniCol) row.push('');
    row[dniCol]=dni;
    sh.appendRow(row);
  } finally { lock.releaseLock(); }
  return {ok:true};
}
function apiDeactivateUser(token, userId) {
  const s=requireSession_(token);
  if(!['SUPERADMIN','ADMIN_EMPRESA'].includes(s.role)) throw new Error('No tenés permiso para administrar usuarios.');
  if(!userId) throw new Error('No se recibió el identificador del usuario.');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh=platformSheet_('Usuarios');
    const values=sh.getDataRange().getValues();
    const index=values.findIndex((r,i)=>i>0 && String(r[0]).trim()===String(userId).trim());
    if(index<1) throw new Error('No se encontró el usuario seleccionado. Actualizá la lista e intentá nuevamente.');
    const row=values[index], rowNumber=index+1;
    if(String(row[0])===String(s.userId)) throw new Error('No podés anular tu propio usuario.');
    if(String(row[5]).toUpperCase()==='SUPERADMIN') throw new Error('Por seguridad, no se puede anular una cuenta SUPERADMIN desde esta pantalla.');
    if(s.role!=='SUPERADMIN' && String(row[6])!==String(s.companyId)) throw new Error('No tenés permiso para modificar usuarios de otra empresa.');
    if(String(row[7]).toLowerCase()==='inactivo') return {ok:true,alreadyInactive:true};
    sh.getRange(rowNumber,8).setValue('Inactivo');
    SpreadsheetApp.flush();
    return {ok:true,status:'Inactivo'};
  } finally { lock.releaseLock(); }
}
function apiUpdateUserDni(token, userId, dniValue) {
  const s=requireSession_(token);
  if(!['SUPERADMIN','ADMIN_EMPRESA'].includes(s.role)) throw new Error('No tenés permiso para modificar usuarios.');
  const dni=String(dniValue||'').replace(/\D/g,'');
  if(!/^\d{7,8}$/.test(dni)) throw new Error('Ingresá un DNI válido de 7 u 8 números.');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh=platformSheet_('Usuarios'), dniCol=ensureUserDniColumn_(sh), rows=sh.getDataRange().getValues();
    const index=rows.slice(1).findIndex(r=>String(r[0])===String(userId));
    if(index<0) throw new Error('No se encontró el usuario seleccionado.');
    const row=rows[index+1], rowNumber=index+2;
    if(s.role!=='SUPERADMIN' && String(row[6])!==String(s.companyId)) throw new Error('No tenés permiso para modificar usuarios de otra empresa.');
    if(rows.slice(1).some((r,i)=>i!==index && String(r[dniCol]||'').replace(/\D/g,'')===dni)) throw new Error('Ese DNI ya está registrado en otro usuario.');
    sh.getRange(rowNumber,dniCol+1).setValue(dni);
    return {ok:true};
  } finally { lock.releaseLock(); }
}
function apiCreateCompany(token,data) {
  const s=requireSession_(token); if(s.role!=='SUPERADMIN') throw new Error('Solo el administrador FG puede crear empresas.');
  data=data||{}; const name=String(data.name||'').trim(); if(!name) throw new Error('Ingresá el nombre de la empresa.');
  const email=String(data.adminEmail||'').trim().toLowerCase(), password=String(data.adminPassword||'');
  const adminDni=String(data.adminDni||'').replace(/\D/g,'');
  if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Correo del administrador inválido.');
  if(email && password.length<14) throw new Error('La contraseña del administrador debe tener al menos 14 caracteres.');
  if(email && !/^\d{7,8}$/.test(adminDni)) throw new Error('Ingresá un DNI válido para el administrador de la empresa.');
  if(email) {
    const users=platformSheet_('Usuarios'), dniCol=ensureUserDniColumn_(users), existing=users.getDataRange().getValues().slice(1);
    if(existing.some(r=>String(r[1]).trim().toLowerCase()===email)) throw new Error('Ese correo ya está registrado.');
    if(existing.some(r=>String(r[dniCol]||'').replace(/\D/g,'')===adminDni)) throw new Error('Ese DNI ya está registrado en otro usuario.');
  }
  const db=SpreadsheetApp.create('FG Solutions - '+name+' - Control de Obras'); ensureTenantSheets_(db);
  const id=Utilities.getUuid(); platformSheet_('Empresas').appendRow([id,name,db.getId(),'Activa',new Date()]);
  if(email) {
    const users=platformSheet_('Usuarios'), dniCol=ensureUserDniColumn_(users);
    const salt=Utilities.getUuid()+Utilities.getUuid();
    const row=[Utilities.getUuid(),email,String(data.adminName||email),salt,passwordHash_(password,salt),'ADMIN_EMPRESA',id,'Activo',new Date()];
    while(row.length<dniCol) row.push('');
    row[dniCol]=adminDni;
    users.appendRow(row);
  }
  return {ok:true,spreadsheetUrl:db.getUrl(),companyId:id};
}
function apiListUsers(token) {
  const s=requireSession_(token);
  if(!['SUPERADMIN','ADMIN_EMPRESA'].includes(s.role)) throw new Error('Sin permiso.');
  const sh=platformSheet_('Usuarios');
  const dniCol=ensureUserDniColumn_(sh);
  return sh.getDataRange().getValues().slice(1)
    .filter(r=>s.role==='SUPERADMIN'||r[6]===s.companyId)
    .map(r=>({id:r[0],email:r[1],name:r[2],role:r[5],status:r[7],dni:r[dniCol]||''}));
}
function readAuditRows_(sh) {
  const values = sh.getDataRange().getDisplayValues();
  if (values.length < 2) return [];
  const headers = values[0];
  return values.slice(1).map(function (r, i) {
    const o = {_row:i + 2}; headers.forEach(function (h,j) { o[h] = r[j]; }); return o;
  }).filter(function (o) { return o.FechaHora; });
}

function auditSnapshot_(obj) {
  const clean = {};
  Object.keys(obj || {}).forEach(function (k) { if (k !== '_row') clean[k] = obj[k]; });
  return JSON.stringify(clean);
}

function appendAudit_(ss, action, type, id, summary, before, after) {
  const sh = ss.getSheetByName('Auditoria');
  let email = '';
  try { email = Session.getActiveUser().getEmail() || ''; } catch (e) { email = ''; }
  sh.appendRow([new Date(), email || 'No disponible', action, type, id, summary,
    typeof before === 'string' ? before : auditSnapshot_(before),
    typeof after === 'string' ? after : auditSnapshot_(after)]);
}

var ACTIVE_DB_ID_ = null;
function getDb_() {
  const id = ACTIVE_DB_ID_ || PropertiesService.getScriptProperties().getProperty('DB_ID');
  if (!id) {
    throw new Error('No se resolvió la base de datos de la empresa. Ingresá nuevamente o verificá la inicialización.');
  }
  const ss = SpreadsheetApp.openById(id);
  // Crea la hoja de auditoría si la base ya existía; no toca las hojas históricas.
  ensureSheet_(ss, 'Auditoria', ['FechaHora','Usuario','Accion','Tipo','RegistroID','Resumen','Antes','Despues']);
  return ss;
}

function ensureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);

  if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#0A1628')
      .setFontColor('#FFFFFF');
    sh.autoResizeColumns(1, headers.length);
  }
}

function readObjects_(sh) {
  const values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0];

  return values.slice(1).map(function (row, i) {
    const obj = {_row:i + 2};
    headers.forEach(function (header, j) {
      let value = row[j];
      if (value instanceof Date) {
        value = Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
      }
      obj[header] = value;
    });
    return obj;
  }).filter(function (obj) { return obj.ID; });
}

function withScriptLock_(callback) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}

function cleanText_(value) {
  return String(value == null ? '' : value).trim().replace(/\s+/g, ' ');
}

function normalizeName_(value) {
  return cleanText_(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es');
}

function normalizeDni_(value) {
  return String(value == null ? '' : value).replace(/\D/g, '');
}

function normalizeDate_(value) {
  if (!value) return '';
  if (value instanceof Date) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  const text = String(value).trim();
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];

  // Admite fechas existentes con formato dd/MM/yyyy.
  const other = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (other) {
    return other[3] + '-' + String(other[2]).padStart(2, '0') + '-' +
      String(other[1]).padStart(2, '0');
  }
  return '';
}

function parseTime_(value) {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function formatDateForMessage_(isoDate) {
  const parts = isoDate.split('-');
  return parts[2] + '/' + parts[1] + '/' + parts[0];
}
