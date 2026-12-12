// node --test tests/doctor-identity.cjs
// Только локальное распознавание. Ответ карточки не подтверждает вход для Debian.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('../doctors.js'), 'utf8');

function fixture(n, change = () => {}) {
  const profiles = [1,2].map(i => ({id:'d'+i, uid:String(100+i), eid:String(i)}));
  const values = new Map(Object.entries({
    currentUserId:String(100+n), currentEmployeeId:String(n), currentOrgId:'3',
    'sqnsmz.doctors':JSON.stringify(profiles), 'sqnsmz.doctorActive':'"d1"'
  }));
  const requests = [];
  const ctx = vm.createContext({
    AbortSignal, location:{pathname:'/admin', search:'', hash:''},
    document:{cookie:'',querySelector:()=>null},
    localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},
    async fetch(url, options) {
      requests.push([url,options.credentials]);
      const employeeInfo = {userID:100+n};
      const response = {ok:true, redirected:false, json:async()=>({model:{fullName:'Тестовый врач',employeeInfo}})};
      change({values, response, employeeInfo});
      return response;
    }
  });
  vm.runInContext(source,ctx);
  return {api:ctx.SQNSMZ_DOCTORS,requests,values};
}

for (const n of [1,2]) test('Одинаковые ФИО, профиль '+n,async()=>{
  const {api,requests}=fixture(n);
  await api._test.identify(true);
  assert.equal(api.current().doc.id,'d'+n);
  assert.deepEqual(requests,[['/admin/employee/getJson/id/'+n,'same-origin']]);
});

for (const [title,change] of [
  ['Чужой пользователь',({employeeInfo})=>employeeInfo.userID=101],
  ['Нет ID',({employeeInfo})=>delete employeeInfo.userID],
  ['Переход на вход',({response})=>response.redirected=true],
  ['Отказ SQNS',({response})=>response.ok=false],
  ['Нет связи',()=>{throw Error('offline')}],
  ['Смена пользователя во время запроса',({values})=>values.set('currentUserId','101')],
  ['Смена сотрудника во время запроса',({values})=>values.set('currentEmployeeId','1')]
]) test(title,async()=>{
  const {api,values}=fixture(2,change);
  const before = values.get('sqnsmz.doctors');
  await api._test.identify(true);
  assert.equal(api._test.ST.mode,'nocheck');
  assert.equal(values.get('sqnsmz.doctors'),before);
  assert.equal(values.get('sqnsmz.doctorActive'),'"d1"');
});
