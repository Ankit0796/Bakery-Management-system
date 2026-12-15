const $=id=>document.getElementById(id), money=n=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2}), today=()=>new Date().toISOString().slice(0,10);
let DATA={orders:[],expenses:[],ingredients:[],recipes:[],customers:[]}, chart;
const DEMO=false;

const API_URL = window.BAKERY_API_URL || 'PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE';
let ownerPin = '';
const pendingApi = new Map();
let apiQueue = Promise.resolve();
function callServer(fn,args=[]){
  const task = () => new Promise((resolve,reject) => {
    if(!ownerPin) return reject(new Error('Enter the bakery access PIN first.'));
    if(!API_URL.startsWith('https://script.google.com/')) return reject(new Error('Set the Apps Script web-app URL in assets/js/config.js.'));
    const requestId = 'req_' + Date.now() + '_' + Math.random().toString(36).slice(2);
    const timer = setTimeout(() => { pendingApi.delete(requestId); reject(new Error('Backend timed out. Please try again.')); }, 35000);
    pendingApi.set(requestId,{resolve,reject,timer});
    $('apiPayload').value = JSON.stringify({requestId, fn, args, pin:ownerPin});
    $('apiForm').action = API_URL;
    $('apiForm').submit();
  });
  const result = apiQueue.then(task,task);
  apiQueue = result.catch(()=>{});
  return result;
}
window.addEventListener('message', event => {
  // The response is accepted only from the hidden API iframe belonging to this page.
  if(event.source !== $('apiFrame').contentWindow || !event.data || !event.data.requestId) return;
  const pending = pendingApi.get(event.data.requestId);
  if(!pending) return;
  clearTimeout(pending.timer); pendingApi.delete(event.data.requestId);
  if(event.data.ok) pending.resolve(event.data.data);
  else pending.reject(new Error(event.data.error || 'The backend request failed.'));
});
async function handlePinLogin(event){
  event.preventDefault();
  const pin=$('ownerPin').value.trim();
  $('pinError').textContent='Checking PIN…';
  ownerPin=pin;
  try{
    const data=await callServer('getAppData');
    DATA={...DATA,...data};
    refreshAll();
    $('authGate').classList.add('hidden');
    $('appShell').classList.remove('hidden');
    $('pinError').textContent='';
  }catch(e){
    ownerPin='';
    $('pinError').textContent=e.message||'Unable to verify PIN. Check your backend configuration.';
  }
}
function signOutOwner(){
  ownerPin='';
  $('ownerPin').value='';
  DATA={orders:[],expenses:[],ingredients:[],recipes:[],customers:[]};
  $('appShell').classList.add('hidden');
  $('authGate').classList.remove('hidden');
}

async function loadData(){try{const d=await callServer('getAppData');DATA={...DATA,...d};refreshAll()}catch(e){console.error(e);toast(e.message||'Could not load data. Check Apps Script deployment.')}} 
function toast(msg){let el=document.createElement('div');el.textContent=msg;Object.assign(el.style,{position:'fixed',bottom:'22px',right:'22px',background:'#20242b',color:'#fff',padding:'12px 16px',borderRadius:'9px',zIndex:99,boxShadow:'0 5px 20px #0002'});document.body.append(el);setTimeout(()=>el.remove(),3500)}
function showPage(page){document.querySelectorAll('.page').forEach(p=>p.classList.toggle('hidden',p.id!==page));document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));let title=({dashboard:'Dashboard',orders:'Cake orders',expenses:'Expenses',ingredients:'Ingredients',recipes:'Recipes & costing',customers:'Customers',reports:'Reports'})[page];$('topTitle').textContent=title;$('crumb').textContent=title.toUpperCase()}
$('nav').addEventListener('click',e=>{let b=e.target.closest('button[data-page]');if(b)showPage(b.dataset.page)});
function refreshAll(){renderDashboard();renderOrders();renderExpenses();renderIngredients();renderRecipes();renderCustomers();renderReports()}
function monthKey(d){return String(d||'').slice(0,7)}
function sum(a,fn){return a.reduce((s,x)=>s+Number(fn(x)||0),0)}
function statusPill(s){let c=['Delivered','Paid','Completed'].includes(s)?'green':['Pending','Preparing','Confirmed'].includes(s)?'amber':['Cancelled','Overdue'].includes(s)?'red':'';return `<span class="pill ${c}">${esc(s||'Pending')}</span>`}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function renderDashboard(){let m=monthKey(today()),orders=DATA.orders,expenses=DATA.expenses;let sales=sum(orders.filter(o=>monthKey(o.orderDate)===m&&o.status!=='Cancelled'),o=>o.totalAmount),cost=sum(expenses.filter(x=>monthKey(x.date)===m),x=>x.amount),open=orders.filter(o=>!['Delivered','Cancelled'].includes(o.status)).length;$('mSales').textContent=money(sales);$('mExpenses').textContent=money(cost);$('mProfit').textContent=money(sales-cost);$('mOrders').textContent=open;$('todayLabel').textContent=new Date().toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'});let low=DATA.ingredients.filter(i=>Number(i.quantity)<=Number(i.reorderLevel));$('stockAlerts').innerHTML=low.length?low.slice(0,5).map(i=>`<div class="activity"><div class="activity-left"><div class="dot">◈</div><div><strong>${esc(i.name)}</strong><small>${Number(i.quantity)} ${esc(i.unit)} remaining</small></div></div><span class="pill red">Low stock</span></div>`).join(''):'<div class="empty">All ingredients are above reorder levels.</div>';$('recentOrders').innerHTML=orders.slice().sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||'')).slice(0,5).map(o=>`<tr><td><b>${esc(o.orderId)}</b></td><td>${esc(o.customerName)}</td><td>${esc(o.deliveryDate)}</td><td>${money(o.totalAmount)}</td><td>${statusPill(o.status)}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No orders recorded yet.</td></tr>';drawChart()}
function drawChart(){let labels=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];let y=new Date().getFullYear();let s=labels.map((_,i)=>sum(DATA.orders.filter(o=>String(o.orderDate||'').startsWith(`${y}-${String(i+1).padStart(2,'0')}`)&&o.status!=='Cancelled'),o=>o.totalAmount));let e=labels.map((_,i)=>sum(DATA.expenses.filter(x=>String(x.date||'').startsWith(`${y}-${String(i+1).padStart(2,'0')}`)),x=>x.amount));if(chart)chart.destroy();let ctx=$('salesChart');chart=new Chart(ctx,{type:'line',data:{labels,datasets:[{label:'Sales',data:s,borderColor:'#b66b45',backgroundColor:'#b66b4520',fill:true,tension:.35},{label:'Expenses',data:e,borderColor:'#6c91a2',backgroundColor:'#6c91a220',fill:true,tension:.35}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom',labels:{usePointStyle:true,boxWidth:7,font:{size:10}}}},scales:{y:{beginAtZero:true,ticks:{callback:v=>'₹'+v.toLocaleString('en-IN'),font:{size:10}},grid:{color:'#f0f0ed'}},x:{grid:{display:false},ticks:{font:{size:10}}}}}})}
function renderOrders(){let q=($('orderSearch')?.value||'').toLowerCase();$('ordersTable').innerHTML=DATA.orders.filter(o=>[o.orderId,o.customerName,o.cakeDescription].join(' ').toLowerCase().includes(q)).map(o=>`<tr><td><b>${esc(o.orderId)}</b></td><td>${esc(o.customerName)}</td><td>${esc(o.cakeDescription)}</td><td>${esc(o.deliveryDate)}</td><td>${money(o.totalAmount)}</td><td>${money(o.amountPaid)}</td><td>${money(Number(o.totalAmount)-Number(o.amountPaid))}</td><td><select onchange="updateStatus('${esc(o.orderId)}',this.value)">${['Pending','Confirmed','Preparing','Ready','Delivered','Cancelled'].map(s=>`<option ${o.status===s?'selected':''}>${s}</option>`).join('')}</select></td><td><button class="btn secondary small" onclick="deleteRecord('orders','${esc(o.orderId)}')">Delete</button></td></tr>`).join('')||'<tr><td colspan="9" class="empty">No matching orders.</td></tr>'}
function renderExpenses(){let q=($('expenseSearch')?.value||'').toLowerCase();$('expensesTable').innerHTML=DATA.expenses.filter(x=>[x.category,x.description,x.date].join(' ').toLowerCase().includes(q)).slice().reverse().map(x=>`<tr><td>${esc(x.date)}</td><td>${esc(x.category)}</td><td>${esc(x.description)}</td><td>${esc(x.paymentMethod)}</td><td><b>${money(x.amount)}</b></td></tr>`).join('')||'<tr><td colspan="5" class="empty">No expenses recorded.</td></tr>'}
function renderIngredients(){$('ingredientsTable').innerHTML=DATA.ingredients.map(i=>{let low=Number(i.quantity)<=Number(i.reorderLevel);return `<tr><td><b>${esc(i.name)}</b></td><td>${esc(i.category)}</td><td>${Number(i.quantity)} ${esc(i.unit)}</td><td>${Number(i.reorderLevel)} ${esc(i.unit)}</td><td>${money(i.unitCost)}</td><td>${money(Number(i.quantity)*Number(i.unitCost))}</td><td>${low?'<span class="pill red">Reorder</span>':'<span class="pill green">In stock</span>'}</td></tr>`}).join('')||'<tr><td colspan="7" class="empty">Add ingredients to start tracking stock.</td></tr>'}
function renderRecipes(){$('recipesTable').innerHTML=DATA.recipes.map(r=>`<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.yieldQty)} units</td><td>${esc(r.ingredientsText||'—')}</td><td>${money(r.batchCost)}</td><td>${money(Number(r.batchCost)/Math.max(1,Number(r.yieldQty)))}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No recipes created yet.</td></tr>'}
function renderCustomers(){$('customersTable').innerHTML=DATA.customers.filter(c=>[c.name,c.phone,c.email].join(' ').toLowerCase().includes(($('customerSearch')?.value||'').toLowerCase())).map(c=>{let os=DATA.orders.filter(o=>o.customerPhone===c.phone);return `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.phone)}</td><td>${esc(c.email)}</td><td>${os.length}</td><td>${money(sum(os,o=>o.totalAmount))}</td></tr>`}).join('')||'<tr><td colspan="5" class="empty">No customers added yet.</td></tr>'}
function renderReports(){let sales=sum(DATA.orders.filter(o=>o.status!=='Cancelled'),o=>o.totalAmount),cost=sum(DATA.expenses,x=>x.amount);$('rSales').textContent=money(sales);$('rExpenses').textContent=money(cost);$('rProfit').textContent=money(sales-cost);$('rOrders').textContent=DATA.orders.length;let y=new Date().getFullYear();$('reportTable').innerHTML=Array.from({length:12},(_,i)=>{let m=`${y}-${String(i+1).padStart(2,'0')}`,s=sum(DATA.orders.filter(o=>monthKey(o.orderDate)===m&&o.status!=='Cancelled'),o=>o.totalAmount),e=sum(DATA.expenses.filter(x=>monthKey(x.date)===m),x=>x.amount);return `<tr><td>${new Date(y,i,1).toLocaleString('en-IN',{month:'long'})}</td><td>${money(s)}</td><td>${money(e)}</td><td><b>${money(s-e)}</b></td></tr>`}).join('')}
function openModal(title,fields,saveFn){$('modalTitle').textContent=title;$('modalBody').innerHTML=`<div class="form-grid">${fields.map(f=>`<div class="field ${f.full?'full':''}"><label>${f.label}</label>${f.type==='select'?`<select name="${f.name}" ${f.required?'required':''}>${f.options.map(x=>`<option>${x}</option>`).join('')}</select>`:`<input name="${f.name}" type="${f.type||'text'}" value="${f.value??''}" placeholder="${f.placeholder||''}" ${f.required?'required':''} ${f.step?'step="'+f.step+'"':''}>`}</div>`).join('')}</div>`;$('modalBackdrop').classList.add('show');$('modalSave').onclick=async()=>{let form=$('modalBody'),data={};for(let el of form.querySelectorAll('input,select')){if(!el.reportValidity())return;data[el.name]=el.value}try{await saveFn(data);closeModal();await loadData();toast('Saved successfully.')}catch(e){toast(e.message||String(e))}}}
function closeModal(){$('modalBackdrop').classList.remove('show')}
function openOrderModal(){openModal('Add cake order',[{name:'customerName',label:'Customer name',required:true},{name:'customerPhone',label:'Phone number',required:true},{name:'cakeDescription',label:'Cake details / flavour',required:true},{name:'orderDate',label:'Order date',type:'date',value:today(),required:true},{name:'deliveryDate',label:'Delivery date',type:'date',required:true},{name:'totalAmount',label:'Order total (₹)',type:'number',step:'0.01',required:true},{name:'amountPaid',label:'Advance received (₹)',type:'number',step:'0.01',value:0},{name:'status',label:'Order status',type:'select',options:['Pending','Confirmed','Preparing','Ready','Delivered','Cancelled']},{name:'notes',label:'Design / size / special instructions',full:true}],d=>callServer('addOrder',[d]))}
function openExpenseModal(){openModal('Add expense',[{name:'date',label:'Expense date',type:'date',value:today(),required:true},{name:'category',label:'Category',type:'select',options:['Ingredients','Packaging','Rent','Electricity','Salaries','Delivery','Marketing','Equipment','Other']},{name:'description',label:'Description',required:true},{name:'amount',label:'Amount (₹)',type:'number',step:'0.01',required:true},{name:'paymentMethod',label:'Payment method',type:'select',options:['Cash','UPI','Card','Bank transfer','Other']}],d=>callServer('addExpense',[d]))}
function openIngredientModal(){openModal('Add ingredient',[{name:'name',label:'Ingredient name',required:true},{name:'category',label:'Category',type:'select',options:['Dairy','Flour & grains','Sweeteners','Chocolate & cocoa','Fruits','Decorations','Other']},{name:'quantity',label:'Opening quantity',type:'number',step:'0.001',required:true},{name:'unit',label:'Unit',type:'select',options:['kg','g','litre','ml','pieces','packets']},{name:'reorderLevel',label:'Reorder level',type:'number',step:'0.001',value:1},{name:'unitCost',label:'Cost per unit (₹)',type:'number',step:'0.01',value:0}],d=>callServer('addIngredient',[d]))}
function openStockModal(){let opts=DATA.ingredients.map(i=>i.name);if(!opts.length){toast('Add an ingredient first.');return}openModal('Record stock movement',[{name:'ingredientName',label:'Ingredient',type:'select',options:opts},{name:'movementType',label:'Movement',type:'select',options:['Purchase / Add','Usage / Remove','Adjustment']},{name:'quantity',label:'Quantity',type:'number',step:'0.001',required:true},{name:'unitCost',label:'Unit cost (₹) — for purchases',type:'number',step:'0.01',value:0},{name:'date',label:'Date',type:'date',value:today()},{name:'notes',label:'Notes'}],d=>callServer('addStockMovement',[d]))}
function openCustomerModal(){openModal('Add customer',[{name:'name',label:'Customer name',required:true},{name:'phone',label:'Phone number',required:true},{name:'email',label:'Email'},{name:'notes',label:'Notes',full:true}],d=>callServer('addCustomer',[d]))}
function openRecipeModal(){let opts=DATA.ingredients.map(i=>i.name);if(!opts.length){toast('Add ingredients before creating recipes.');return}openModal('Add recipe',[{name:'name',label:'Recipe name',required:true},{name:'yieldQty',label:'Number of cakes / units per batch',type:'number',value:1,required:true},{name:'ingredientsText',label:'Ingredients and quantities (e.g. Flour 500g, sugar 200g)',full:true,required:true}],d=>callServer('addRecipe',[d]))}
async function updateStatus(id,status){try{await callServer('updateOrderStatus',[id,status]);await loadData()}catch(e){toast(e.message)}}
async function deleteRecord(type,id){if(!confirm('Delete this record? This cannot be undone.'))return;try{await callServer('deleteRecord',[type,id]);await loadData();toast('Record deleted.')}catch(e){toast(e.message)}}
window.addEventListener('load',()=>{ $('pinLoginForm').addEventListener('submit',handlePinLogin); });
