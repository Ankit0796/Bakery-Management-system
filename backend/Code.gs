const PROP = PropertiesService.getScriptProperties();
const SHEETS = {
  Orders: ['orderId','orderDate','deliveryDate','customerName','customerPhone','cakeDescription','totalAmount','amountPaid','status','notes','createdAt'],
  Expenses: ['expenseId','date','category','description','amount','paymentMethod','createdAt'],
  Ingredients: ['ingredientId','name','category','quantity','unit','reorderLevel','unitCost','updatedAt'],
  StockMovements: ['movementId','date','ingredientName','movementType','quantity','unitCost','notes','createdAt'],
  Recipes: ['recipeId','name','yieldQty','ingredientsText','batchCost','createdAt'],
  Customers: ['customerId','name','phone','email','notes','createdAt']
};

function doGet() {
  return HtmlService.createHtmlOutput('Crumb & Co. bakery API is running.');
}

function doPost(e) {
  let requestId = '';
  try {
    const payload = JSON.parse((e && e.parameter && e.parameter.payload) || '{}');
    requestId = String(payload.requestId || '');
    verifyBakeryPin_(payload.pin);
    setupSheets_();
    const result = dispatch_(payload.fn, payload.args || []);
    return responsePage_({requestId, ok:true, data:result});
  } catch (err) {
    return responsePage_({requestId, ok:false, error:String(err && err.message || err)});
  }
}

function responsePage_(message) {
  const origin = requiredProp_('FRONTEND_ORIGIN');
  const json = JSON.stringify(message).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  const html = '<!doctype html><html><head><meta charset="utf-8"></head><body><script>window.parent.postMessage(' +
    json + ',' + JSON.stringify(origin) + ');</script></body></html>';
  return HtmlService.createHtmlOutput(html).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function verifyBakeryPin_(pin) {
  pin = String(pin || '').trim();
  if (!/^\d{8,12}$/.test(pin)) throw new Error('Enter a valid 8–12 digit PIN.');
  const cache = CacheService.getScriptCache();
  const attempts = Number(cache.get('bakery_pin_attempts') || 0);
  if (attempts >= 5) throw new Error('Too many incorrect attempts. Please wait 15 minutes and try again.');
  const salt = requiredProp_('PIN_SALT');
  const expected = requiredProp_('PIN_HASH');
  const actual = pinHash_(pin, salt);
  if (actual !== expected) {
    cache.put('bakery_pin_attempts', String(attempts + 1), 900);
    throw new Error('Incorrect PIN. Please try again.');
  }
  cache.remove('bakery_pin_attempts');
  return true;
}

function pinHash_(pin, salt) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(digest);
}

// Run manually from the bound Apps Script editor to set or change the owner's PIN.
function configureBakeryPin() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt('Set bakery access PIN', 'Enter a new 8–12 digit numeric PIN. Share it privately with the bakery owner.', ui.ButtonSet.OK_CANCEL);
  if (response.getSelectedButton() !== ui.Button.OK) return 'PIN setup cancelled.';
  const pin = response.getResponseText().trim();
  if (!/^\d{8,12}$/.test(pin)) throw new Error('PIN must contain 8–12 digits.');
  const salt = Utilities.getUuid() + Utilities.getUuid();
  PROP.setProperty('PIN_SALT', salt);
  PROP.setProperty('PIN_HASH', pinHash_(pin, salt));
  CacheService.getScriptCache().remove('bakery_pin_attempts');
  ui.alert('Bakery PIN saved successfully. The PIN itself is not stored in the script properties.');
  return 'Bakery PIN configured.';
}

function dispatch_(fn, args) {
  const routes = {
    getAppData: getAppData,
    addOrder: addOrder,
    addExpense: addExpense,
    addIngredient: addIngredient,
    addStockMovement: addStockMovement,
    addCustomer: addCustomer,
    addRecipe: addRecipe,
    updateOrderStatus: updateOrderStatus,
    deleteRecord: deleteRecord
  };
  if (!Object.prototype.hasOwnProperty.call(routes, fn)) throw new Error('Unknown API action.');
  return routes[fn].apply(null, args);
}

function requiredProp_(key) {
  const value = PROP.getProperty(key);
  if (!value) throw new Error('Backend configuration is missing: ' + key);
  return value.trim();
}
function spreadsheet_() { return SpreadsheetApp.openById(requiredProp_('SPREADSHEET_ID')); }

function setupSheets_() {
  const ss = spreadsheet_();
  Object.keys(SHEETS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1,1,1,SHEETS[name].length).setValues([SHEETS[name]]);
      sh.setFrozenRows(1);
      sh.getRange(1,1,1,SHEETS[name].length).setFontWeight('bold').setBackground('#f4e7df');
    }
  });
}
function readSheet_(name) {
  const sh = spreadsheet_().getSheetByName(name);
  if (sh.getLastRow() < 2) return [];
  const values = sh.getRange(1,1,sh.getLastRow(),sh.getLastColumn()).getValues();
  const headers = values.shift();
  return values.filter(r => r.some(v => v !== '')).map(r => {
    const obj = {};
    headers.forEach((h,i) => obj[h] = r[i] instanceof Date ?
      Utilities.formatDate(r[i], Session.getScriptTimeZone(), 'yyyy-MM-dd') : r[i]);
    return obj;
  });
}
function append_(sheetName,obj) {
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const sh = spreadsheet_().getSheetByName(sheetName);
    sh.appendRow(SHEETS[sheetName].map(h => obj[h] === undefined ? '' : obj[h]));
  } finally { lock.releaseLock(); }
}
function id_(prefix) { return prefix + '-' + Utilities.getUuid().slice(0,8).toUpperCase(); }
function now_() { return new Date().toISOString(); }
function num_(v,label) {
  const n = Number(v);
  if (!isFinite(n) || n < 0) throw new Error('Enter a valid non-negative value for ' + label + '.');
  return n;
}
function getAppData() {
  return {orders:readSheet_('Orders'),expenses:readSheet_('Expenses'),ingredients:readSheet_('Ingredients'),
    recipes:readSheet_('Recipes'),customers:readSheet_('Customers')};
}
function addOrder(d) {
  if (!d.customerName || !d.customerPhone || !d.cakeDescription) throw new Error('Customer and cake details are required.');
  const total=num_(d.totalAmount,'order total'), paid=num_(d.amountPaid || 0,'advance');
  if (paid>total) throw new Error('Advance payment cannot exceed the order total.');
  const obj={...d,orderId:id_('ORD'),totalAmount:total,amountPaid:paid,createdAt:now_()};
  append_('Orders',obj); upsertCustomer_({name:d.customerName,phone:d.customerPhone,email:'',notes:''});
  return {success:true,orderId:obj.orderId};
}
function addExpense(d) {
  if (!d.description) throw new Error('Expense description is required.');
  append_('Expenses',{...d,expenseId:id_('EXP'),amount:num_(d.amount,'amount'),createdAt:now_()});
  return {success:true};
}
function addIngredient(d) {
  if (!d.name || !d.unit) throw new Error('Ingredient name and unit are required.');
  if (readSheet_('Ingredients').some(x=>String(x.name).toLowerCase()===String(d.name).toLowerCase()))
    throw new Error('This ingredient already exists.');
  append_('Ingredients',{...d,ingredientId:id_('ING'),quantity:num_(d.quantity,'quantity'),
    reorderLevel:num_(d.reorderLevel || 0,'reorder level'),unitCost:num_(d.unitCost || 0,'unit cost'),updatedAt:now_()});
  return {success:true};
}
function addStockMovement(d) {
  const rows=readSheet_('Ingredients'), item=rows.find(x=>x.name===d.ingredientName);
  if (!item) throw new Error('Ingredient not found.');
  const q=num_(d.quantity,'quantity'); let next=Number(item.quantity);
  if (d.movementType==='Purchase / Add') next+=q;
  else if (d.movementType==='Usage / Remove') next-=q;
  else next=q;
  if (next<0) throw new Error('Insufficient stock. Available: '+item.quantity+' '+item.unit);
  const sh=spreadsheet_().getSheetByName('Ingredients'), row=rows.findIndex(x=>x.ingredientId===item.ingredientId)+2;
  sh.getRange(row,SHEETS.Ingredients.indexOf('quantity')+1).setValue(next);
  sh.getRange(row,SHEETS.Ingredients.indexOf('updatedAt')+1).setValue(now_());
  if (d.movementType==='Purchase / Add' && Number(d.unitCost || 0)>0) {
    const cost=num_(d.unitCost,'unit cost');
    sh.getRange(row,SHEETS.Ingredients.indexOf('unitCost')+1).setValue(cost);
    addExpense({date:d.date,category:'Ingredients',description:'Stock purchase: '+d.ingredientName,
      amount:q*cost,paymentMethod:'Not specified'});
  }
  append_('StockMovements',{...d,movementId:id_('MOV'),quantity:q,unitCost:Number(d.unitCost || 0),createdAt:now_()});
  return {success:true,newQuantity:next};
}
function addCustomer(d) { upsertCustomer_(d); return {success:true}; }
function upsertCustomer_(d) {
  const sh=spreadsheet_().getSheetByName('Customers'), rows=readSheet_('Customers');
  const idx=rows.findIndex(x=>String(x.phone)===String(d.phone));
  const obj={...d,customerId:idx>=0?rows[idx].customerId:id_('CUS'),createdAt:idx>=0?rows[idx].createdAt:now_()};
  if (idx>=0) sh.getRange(idx+2,1,1,SHEETS.Customers.length).setValues([SHEETS.Customers.map(h=>obj[h] || '')]);
  else append_('Customers',obj);
}
function addRecipe(d) {
  const ingredients=readSheet_('Ingredients'), text=String(d.ingredientsText || '');
  const batchCost=ingredients.reduce((total,item)=>{
    const escaped=item.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const match=text.match(new RegExp(escaped+'\\s*[:=-]?\\s*(\\d+(?:\\.\\d+)?)\\s*(kg|g|litre|ml|pieces|packets)?','i'));
    if(!match)return total;
    let qty=Number(match[1]), unit=(match[2] || item.unit).toLowerCase(), base=item.unit.toLowerCase();
    if(base==='kg'&&unit==='g')qty/=1000;if(base==='g'&&unit==='kg')qty*=1000;
    if(base==='litre'&&unit==='ml')qty/=1000;if(base==='ml'&&unit==='litre')qty*=1000;
    return total+qty*Number(item.unitCost || 0);
  },0);
  append_('Recipes',{...d,recipeId:id_('REC'),yieldQty:num_(d.yieldQty,'yield quantity'),batchCost,createdAt:now_()});
  return {success:true,batchCost};
}
function updateOrderStatus(orderId,status) {
  const sh=spreadsheet_().getSheetByName('Orders'), rows=readSheet_('Orders'), idx=rows.findIndex(x=>x.orderId===orderId);
  if(idx<0)throw new Error('Order not found.');
  sh.getRange(idx+2,SHEETS.Orders.indexOf('status')+1).setValue(status);return {success:true};
}
function deleteRecord(type,id) {
  const map={orders:['Orders','orderId'],expenses:['Expenses','expenseId']};
  if(!map[type])throw new Error('Deleting this record type is not supported.');
  const [sheetName,key]=map[type],sh=spreadsheet_().getSheetByName(sheetName);
  const rows=readSheet_(sheetName),idx=rows.findIndex(x=>x[key]===id);
  if(idx<0)throw new Error('Record not found.');
  sh.deleteRow(idx+2);return {success:true};
}


// Run this once manually from the Apps Script editor after setting Script Properties.
// It creates the database tabs and requests spreadsheet permissions.
function initializeBakeryBackend() {
  setupSheets_();
  return 'Bakery backend initialized.';
}
