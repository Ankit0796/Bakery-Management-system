const $=id=>document.getElementById(id), money=n=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2}), today=()=>new Date().toISOString().slice(0,10);
let DATA={orders:[],expenses:[],ingredients:[],recipes:[],customers:[],menuItems:[],wholesaleMenuItems:[]}, chart;
const DEMO=false;

const API_URL = window.BAKERY_API_URL || 'https://script.google.com/macros/s/AKfycbzRhlnWoOBW55tQOyan9ArZL_Thidjq1QMqiVwZceBuIeqcTGqf6rbfsLvPSInDHmGN/exec';
const pendingApi = new Map();
let apiQueue = Promise.resolve();
function callServer(fn,args=[]){
  const task = () => new Promise((resolve,reject) => {
    if(!API_URL.startsWith('https://script.google.com/')) return reject(new Error('Set the Apps Script web-app URL in assets/js/config.js.'));
    const requestId = 'req_' + Date.now() + '_' + Math.random().toString(36).slice(2);
    const timer = setTimeout(() => { pendingApi.delete(requestId); reject(new Error('Backend timed out. Please try again.')); }, 35000);
    pendingApi.set(requestId,{resolve,reject,timer});
    $('apiPayload').value = JSON.stringify({requestId, fn, args});
    $('apiForm').action = API_URL;
    $('apiForm').submit();
  });
  const result = apiQueue.then(task,task);
  apiQueue = result.catch(()=>{});
  return result;
}
window.addEventListener('message', event => {
  // Apps Script HtmlService responses run in a nested Google sandbox iframe,
  // so event.source is not the outer apiFrame.contentWindow. Accept only
  // Google-origin messages that match a currently pending, unguessable request ID.
  const isGoogleOrigin = event.origin === 'https://script.google.com' ||
    event.origin === 'https://script.googleusercontent.com' ||
    event.origin.endsWith('.googleusercontent.com');
  if(!isGoogleOrigin || !event.data || typeof event.data.requestId !== 'string') return;
  const pending = pendingApi.get(event.data.requestId);
  if(!pending) return;
  clearTimeout(pending.timer); pendingApi.delete(event.data.requestId);
  if(event.data.ok) pending.resolve(event.data.data);
  else pending.reject(new Error(event.data.error || 'The backend request failed.'));
});
let initialDataLoaded = false;
async function loadData(){
  const appShell = $('appShell');
  if (!initialDataLoaded && appShell) appShell.classList.add('data-loading');
  try {
    const d = await callServer('getAppData');
    DATA = {...DATA, ...d};
    refreshAll();
    initialDataLoaded = true;
  } catch(e) {
    console.error(e);
    toast(e.message || 'Could not load data. Check Apps Script deployment.');
  } finally {
    if (appShell) appShell.classList.remove('data-loading');
  }
} 
function toast(msg){let el=document.createElement('div');el.textContent=msg;Object.assign(el.style,{position:'fixed',bottom:'22px',right:'22px',background:'#20242b',color:'#fff',padding:'12px 16px',borderRadius:'9px',zIndex:99,boxShadow:'0 5px 20px #0002'});document.body.append(el);setTimeout(()=>el.remove(),3500)}
function showPage(page){document.querySelectorAll('.page').forEach(p=>p.classList.toggle('hidden',p.id!==page));document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));let title=({dashboard:'Dashboard',orders:'Cake orders',expenses:'Expenses',menu:'Menu & prices','wholesale-menu':'Wholesale menu',ingredients:'Ingredients',recipes:'Recipes & costing',customers:'Customers',reports:'Reports'})[page];$('topTitle').textContent=title;$('crumb').textContent=title.toUpperCase()}
$('nav').addEventListener('click',e=>{let b=e.target.closest('button[data-page]');if(b)showPage(b.dataset.page)});
function getLeaderboardDateStart(period){
  const now=new Date();now.setHours(0,0,0,0);
  if(period==='all')return null;
  if(period==='year')return new Date(now.getFullYear(),0,1);
  if(period==='month')return new Date(now.getFullYear(),now.getMonth(),1);
  const start=new Date(now);const day=(now.getDay()+6)%7;start.setDate(now.getDate()-day);return start;
}
function renderProductLeaderboard(){
  const body=$('productLeaderboard'),summary=$('leaderboardSummary');if(!body||!summary)return;
summary.style.display='none';
  const metric=$('leaderboardMetric')?.value||'quantity',period=$('leaderboardPeriod')?.value||'month',start=getLeaderboardDateStart(period),end=new Date();end.setHours(23,59,59,999);
  const products=new Map();
  DATA.orders.filter(o=>String(o.status||'').toLowerCase()==='delivered').forEach(order=>{
    // Use order date for sales-period filtering; delivery dates can be in the future or changed later.
    const rawDate=String(order.orderDate||order.deliveryDate||'').slice(0,10);if(!rawDate)return;
    const orderDate=new Date(rawDate+'T12:00:00');if(Number.isNaN(orderDate.getTime())||(start&&orderDate<start)||orderDate>end)return;
    let items=[];try{items=JSON.parse(order.itemsJson||'[]')}catch(_){items=[]}
    // Older orders were saved with cakeDescription and totalAmount only. Include them too.
    if(!Array.isArray(items)||!items.length){
      const description=String(order.cakeDescription||'').trim();
      if(description){
        const match=description.match(/^\s*(\d+(?:\.\d+)?)\s*[×xX]\s*(.+)$/);
        const qty=match?Number(match[1]):1;
        const name=(match?match[2]:description).trim();
        if(name&&qty>0)items=[{name,quantity:qty,lineTotal:Number(order.totalAmount||0)}];
      }
    }
    const seenInOrder=new Set();
    items.forEach(item => {
  const menuItemId = String(item.menuItemId || '').trim();
  const qty = Number(item.quantity || 0);

  if (!menuItemId || !Number.isFinite(qty) || qty <= 0) return;

  // Find the product using its ID in either menu
  const menuItem = [
    ...(DATA.menuItems || []),
    ...(DATA.wholesaleMenuItems || [])
  ].find(m => String(m.menuItemId) === menuItemId);

  const name = String(item.name || menuItem?.name || menuItemId).trim();

  const unitPrice = Number(item.unitPrice || 0);
  const lineRevenue = Number(
    item.lineTotal ?? (unitPrice * qty)
  );

  if (!products.has(menuItemId)) {
    products.set(menuItemId, {
      menuItemId,
      name,
      quantity: 0,
      revenue: 0,
      orders: 0
    });
  }

  const product = products.get(menuItemId);
  product.quantity += qty;
  product.revenue += Number.isFinite(lineRevenue) ? lineRevenue : 0;

  if (!seenInOrder.has(menuItemId)) {
    product.orders += 1;
    seenInOrder.add(menuItemId);
  }
});
  });
  const rows=[...products.values()].sort((a,b)=>metric==='revenue'?b.revenue-a.revenue:b.quantity-a.quantity);
  if(!rows.length){summary.innerHTML='<div class="leaderboard-empty"><strong>No delivered product sales in this period yet.</strong><span>Once an order is marked Delivered, its products will appear here automatically.</span></div>';body.innerHTML='<tr><td colspan="6" class="empty">No product sales data available.</td></tr>';return}
  const top=rows[0];summary.innerHTML=`<div class="leaderboard-highlight"><span class="leaderboard-trophy">🏆</span><div><small>${metric==='revenue'?'Highest revenue product':'Top selling product'}</small><strong>${esc(top.name)}</strong></div><b>${metric==='revenue'?money(top.revenue):top.quantity+' units'}</b></div><div class="leaderboard-total"><span>${rows.length} products sold</span><span>${rows.reduce((n,p)=>n+p.quantity,0)} total units</span><span>${money(rows.reduce((n,p)=>n+p.revenue,0))} total revenue</span></div>`;
  body.innerHTML=rows.slice(0,10).map((p,i)=>`<tr><td><span class="rank-number ${i<3?'rank-top':''}">${i+1}</span></td><td><b>${esc(p.name)}</b></td><td>${p.quantity.toLocaleString('en-IN')}</td><td>${p.orders.toLocaleString('en-IN')}</td><td><b>${money(p.revenue)}</b></td><td>${money(p.quantity?p.revenue/p.quantity:0)}</td></tr>`).join('');
}

function drawChart(range){
  if(!range) return;

  const start=new Date(range.start+'T00:00:00');
  const end=new Date(range.end+'T00:00:00');

  const days=Math.round((end-start)/86400000)+1;
  const daily=range.mode==='month'||days<=31;

  const buckets=[];

  if(daily){
    const current=new Date(start);

    while(current<=end){
      const key=localDateKey(current);

      buckets.push({
        key,
        label:current.toLocaleDateString('en-IN',{
          day:'numeric',
          month:'short'
        })
      });

      current.setDate(current.getDate()+1);
    }
  }else{
    const current=new Date(start.getFullYear(),start.getMonth(),1);

    while(current<=end){
      buckets.push({
        key:monthKey(localDateKey(current)),
        label:current.toLocaleDateString('en-IN',{
          month:'short',
          year:'numeric'
        })
      });

      current.setMonth(current.getMonth()+1);
    }
  }

  const getBucket=date=>daily
    ?String(date||'').slice(0,10)
    :monthKey(date);

  const sales=buckets.map(b=>sum(
    DATA.orders.filter(o=>
      o.status!=='Cancelled' &&
      isWithinDateRange(o.orderDate,range) &&
      getBucket(o.orderDate)===b.key
    ),
    o=>o.totalAmount
  ));

  const expenses=buckets.map(b=>sum(
    DATA.expenses.filter(x=>
      isWithinDateRange(x.date,range) &&
      getBucket(x.date)===b.key
    ),
    x=>x.amount
  ));

  const canvas=$('salesChart');

  if(!canvas) return;

  if(chart) chart.destroy();

  chart=new Chart(canvas,{
    type:'line',

    data:{
      labels:buckets.map(b=>b.label),

      datasets:[
        {
          label:'Sales',
          data:sales,
          borderColor:'#b66b45',
          backgroundColor:'#b66b4520',
          fill:true,
          tension:.35,
          pointRadius:3,
          pointHoverRadius:5
        },
        {
          label:'Expenses',
          data:expenses,
          borderColor:'#6c91a2',
          backgroundColor:'#6c91a220',
          fill:true,
          tension:.35,
          pointRadius:3,
          pointHoverRadius:5
        }
      ]
    },

    options:{
      responsive:true,
      maintainAspectRatio:false,

      interaction:{
        intersect:false,
        mode:'index'
      },

      plugins:{
        legend:{
          position:'bottom',
          labels:{
            usePointStyle:true,
            boxWidth:8,
            padding:18,
            font:{size:11}
          }
        }
      },

      scales:{
        y:{
          beginAtZero:true,
          ticks:{
            callback:v=>'₹'+v.toLocaleString('en-IN'),
            font:{size:10}
          },
          grid:{color:'#f0f0ed'}
        },

        x:{
          grid:{display:false},
          ticks:{
            font:{size:10},
            maxRotation:0,
            autoSkip:true,
            maxTicksLimit:12
          }
        }
      }
    }
  });
}
function refreshAll(){renderDashboard();renderOrders();renderExpenses();renderMenuItems();renderWholesaleMenuItems();renderIngredients();renderRecipes();renderCustomers();renderReports()}
function monthKey(d){return String(d||'').slice(0,7)}
function localDateKey(date){
  const y=date.getFullYear();
  const m=String(date.getMonth()+1).padStart(2,'0');
  const d=String(date.getDate()).padStart(2,'0');
  return `${y}-${m}-${d}`;
}

function updateDateFilterVisibility(prefix){
  const mode=$(prefix+'DateMode').value;
  const month=$(prefix+'Month');
  const year=$(prefix+'Year');
  const start=$(prefix+'Start');
  const end=$(prefix+'End');

  month.style.display=mode==='month'?'':'none';
  year.style.display=mode==='year'?'':'none';
  start.style.display=mode==='custom'?'':'none';
  end.style.display=mode==='custom'?'':'none';

  const now=new Date();

  if(!month.value) month.value=monthKey(today());
  if(!year.value) year.value=now.getFullYear();
  if(!start.value) start.value=localDateKey(new Date(now.getFullYear(),now.getMonth(),1));
  if(!end.value) end.value=today();
}

function getDateRange(prefix){
  const mode=$(prefix+'DateMode').value;
  let start,end;

  if(mode==='month'){
    const month=$(prefix+'Month').value;
    if(!month) return null;

    start=month+'-01';
    const [y,m]=month.split('-').map(Number);
    end=localDateKey(new Date(y,m,0));

  }else if(mode==='year'){
    const year=Number($(prefix+'Year').value);
    if(!Number.isInteger(year)||year<2000||year>2100) return null;

    start=`${year}-01-01`;
    end=`${year}-12-31`;

  }else{
    start=$(prefix+'Start').value;
    end=$(prefix+'End').value;

    if(!start||!end||start>end) return null;
  }

  return {start,end,mode};
}

function isWithinDateRange(date,range){
  const value=String(date||'').slice(0,10);
  return value>=range.start&&value<=range.end;
}

function applyDateFilter(prefix){
  const range=getDateRange(prefix);

  if(!range){
    toast('Please select a valid date range.');
    return;
  }

  if(prefix==='dashboard'){
    renderDashboard();
  }else{
    renderReports();
  }
}
function sum(a,fn){return a.reduce((s,x)=>s+Number(fn(x)||0),0)}
function statusPill(s){let c=['Delivered','Paid','Completed'].includes(s)?'green':['Pending','Preparing','Confirmed'].includes(s)?'amber':['Cancelled','Overdue'].includes(s)?'red':'';return `<span class="pill ${c}">${esc(s||'Pending')}</span>`}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function renderDashboard(){
  const range=getDateRange('dashboard');
  if(!range) return;

  const orders=DATA.orders;
  const expenses=DATA.expenses;

  const filteredOrders=orders.filter(o=>
    isWithinDateRange(o.orderDate,range)&&o.status!=='Cancelled'
  );

  const filteredExpenses=expenses.filter(x=>
    isWithinDateRange(x.date,range)
  );

  const sales=sum(filteredOrders,o=>o.totalAmount);
  const cost=sum(filteredExpenses,x=>x.amount);

  const open=orders.filter(o=>
    !['Delivered','Cancelled'].includes(o.status)
  ).length;

  $('mSales').textContent=money(sales);
  $('mExpenses').textContent=money(cost);
  $('mProfit').textContent=money(sales-cost);
  $('mOrders').textContent=open;

  $('todayLabel').textContent=new Date().toLocaleDateString(
    'en-IN',
    {weekday:'long',day:'numeric',month:'long',year:'numeric'}
  );

  const low=DATA.ingredients.filter(
    i=>Number(i.quantity)<=Number(i.reorderLevel)
  );

  $('stockAlerts').innerHTML=low.length
    ?low.slice(0,5).map(i=>
      `<div class="activity">
        <div class="activity-left">
          <div class="dot">◈</div>
          <div>
            <strong>${esc(i.name)}</strong>
            <small>${Number(i.quantity)} ${esc(i.unit)} remaining</small>
          </div>
        </div>
        <span class="pill red">Low stock</span>
      </div>`
    ).join('')
    :'<div class="empty">All ingredients are above reorder levels.</div>';

  $('recentOrders').innerHTML=orders.slice()
    .sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||''))
    .slice(0,5)
    .map(o=>`<tr>
      <td><b>${esc(o.orderId)}</b></td>
      <td>${esc(o.customerName)}</td>
      <td>${esc(o.deliveryDate)}</td>
      <td>${money(o.totalAmount)}</td>
      <td>${statusPill(o.status)}</td>
    </tr>`)
    .join('')
    ||'<tr><td colspan="5" class="empty">No orders recorded yet.</td></tr>';

  drawChart(range);
  renderProductLeaderboard();
}
function drawChart(range){
  if(!range) return;

  const start=new Date(range.start+'T00:00:00');
  const end=new Date(range.end+'T00:00:00');

  const days=Math.round((end-start)/86400000)+1;
  const daily=range.mode==='month'||days<=31;

  const buckets=[];

  if(daily){
    const current=new Date(start);

    while(current<=end){
      const key=localDateKey(current);
      buckets.push({
        key,
        label:current.toLocaleDateString('en-IN',{
          day:'numeric',
          month:'short'
        })
      });
      current.setDate(current.getDate()+1);
    }
  }else{
    const current=new Date(start.getFullYear(),start.getMonth(),1);

    while(current<=end){
      buckets.push({
        key:monthKey(localDateKey(current)),
        label:current.toLocaleDateString('en-IN',{month:'short',year:'numeric'})
      });
      current.setMonth(current.getMonth()+1);
    }
  }

  const getBucket=date=>daily
    ?String(date||'').slice(0,10)
    :monthKey(date);

  const sales=buckets.map(b=>sum(
    DATA.orders.filter(o=>
      o.status!=='Cancelled'&&
      isWithinDateRange(o.orderDate,range)&&
      getBucket(o.orderDate)===b.key
    ),
    o=>o.totalAmount
  ));

  const expenses=buckets.map(b=>sum(
    DATA.expenses.filter(x=>
      isWithinDateRange(x.date,range)&&
      getBucket(x.date)===b.key
    ),
    x=>x.amount
  ));

  if(chart) chart.destroy();

  chart=new Chart($('salesChart'),{
    type:'line',
    data:{
      labels:buckets.map(b=>b.label),
      datasets:[
        {
          label:'Sales',
          data:sales,
          borderColor:'#b66b45',
          backgroundColor:'#b66b4520',
          fill:true,
          tension:.35
        },
        {
          label:'Expenses',
          data:expenses,
          borderColor:'#6c91a2',
          backgroundColor:'#6c91a220',
          fill:true,
          tension:.35
        }
      ]
    },
    options:{
      responsive:true,
      maintainAspectRatio:false,
      plugins:{
        legend:{
          position:'bottom',
          labels:{usePointStyle:true,boxWidth:7,font:{size:10}}
        }
      },
      scales:{
        y:{
          beginAtZero:true,
          ticks:{
            callback:v=>'₹'+v.toLocaleString('en-IN'),
            font:{size:10}
          },
          grid:{color:'#f0f0ed'}
        },
        x:{
          grid:{display:false},
          ticks:{font:{size:10}}
        }
      }
    }
  });
}
function renderOrders(){let q=($('orderSearch')?.value||'').toLowerCase();$('ordersTable').innerHTML=DATA.orders.filter(o=>[o.orderId,o.customerName,o.cakeDescription].join(' ').toLowerCase().includes(q)).map(o=>`<tr><td><b>${esc(o.orderId)}</b></td><td>${esc(o.customerName)}</td><td>${esc(o.cakeDescription)}</td><td>${esc(o.deliveryDate)}</td><td>${money(o.totalAmount)}</td><td>${money(o.amountPaid)}</td><td>${money(Number(o.totalAmount)-Number(o.amountPaid))}</td><td><select onchange="updateStatus('${esc(o.orderId)}',this.value)">${['Pending','Confirmed','Preparing','Ready','Delivered','Cancelled'].map(s=>`<option ${o.status===s?'selected':''}>${s}</option>`).join('')}</select></td><td><button class="btn secondary small" onclick="editOrder('${esc(o.orderId)}')">Edit</button> <button class="btn secondary small" onclick="deleteRecord('orders','${esc(o.orderId)}')">Delete</button></td></tr>`).join('')||'<tr><td colspan="9" class="empty">No matching orders.</td></tr>'}
function renderExpenses(){let q=($('expenseSearch')?.value||'').toLowerCase();$('expensesTable').innerHTML=DATA.expenses.filter(x=>[x.category,x.description,x.date].join(' ').toLowerCase().includes(q)).slice().reverse().map(x=>`<tr><td>${esc(x.date)}</td><td>${esc(x.category)}</td><td>${esc(x.description)}</td><td>${esc(x.paymentMethod)}</td><td><b>${money(x.amount)}</b></td><td><button class="btn secondary small" onclick="editExpense('${esc(x.expenseId)}')">Edit</button> <button class="btn secondary small" onclick="deleteRecord('expenses','${esc(x.expenseId)}')">Delete</button></td></tr>`).join('')||'<tr><td colspan="6" class="empty">No expenses recorded.</td></tr>'}

function editOrder(id){
  const o=DATA.orders.find(x=>String(x.orderId)===String(id));if(!o)return;
  openModal('Edit cake order',[
    {name:'customerName',label:'Customer name',value:o.customerName,required:true},
    {name:'customerPhone',label:'Phone number',value:o.customerPhone,required:true},
    {name:'customerAddress',label:'Customer address',value:o.customerAddress||'',full:true},
    {name:'orderDate',label:'Order date',type:'date',value:o.orderDate,required:true},
    {name:'deliveryDate',label:'Delivery date',type:'date',value:o.deliveryDate,required:true},
    {name:'cakeDescription',label:'Dish / cake details',value:o.cakeDescription||'',full:true,required:true},
    {name:'totalAmount',label:'Order total (₹)',type:'number',step:'0.01',value:o.totalAmount,required:true},
    {name:'amountPaid',label:'Advance received (₹)',type:'number',step:'0.01',value:o.amountPaid||0},
    {name:'status',label:'Order status',type:'select',options:['Pending','Confirmed','Preparing','Ready','Delivered','Cancelled'],value:o.status},
    {name:'notes',label:'Design / size / special instructions',value:o.notes||'',full:true}
  ],d=>callServer('updateOrder',[id,d]));
}
function editExpense(id){
  const x=DATA.expenses.find(v=>String(v.expenseId)===String(id));if(!x)return;
  openModal('Edit expense',[
    {name:'date',label:'Expense date',type:'date',value:x.date,required:true},
    {name:'category',label:'Category',type:'select',options:['Ingredients','Packaging','Rent','Electricity','Salaries','Delivery','Marketing','Equipment','Other'],value:x.category},
    {name:'description',label:'Description',value:x.description||'',required:true},
    {name:'amount',label:'Amount (₹)',type:'number',step:'0.01',value:x.amount,required:true},
    {name:'paymentMethod',label:'Payment method',type:'select',options:['Cash','UPI','Card','Bank transfer','Other'],value:x.paymentMethod}
  ],d=>callServer('updateExpense',[id,d]));
}
function renderMenuItems(){const q=($('menuSearch')?.value||'').toLowerCase();const rows=(DATA.menuItems||[]).filter(x=>[x.name,x.category,x.unitLabel].join(' ').toLowerCase().includes(q));$('menuItemsTable').innerHTML=rows.map(x=>`<tr><td>${esc(x.category)}</td><td><b>${esc(x.name)}</b>${String(x.isHamper).toLowerCase()==='true'?'<div class="field-help">Hamper · packing '+money(x.packingCharge)+'</div>':''}</td><td>${esc(x.unitLabel||'—')}</td><td><b>${money(x.price)}</b></td><td>${String(x.active).toLowerCase()==='false'?'<span class="pill red">Inactive</span>':'<span class="pill green">Active</span>'}</td><td><button class="btn secondary small" onclick="editMenuPrice('${esc(x.menuItemId)}')">Edit price</button></td></tr>`).join('')||'<tr><td colspan="6" class="empty">No regular menu items found.</td></tr>'}
function renderWholesaleMenuItems(){const q=($('wholesaleMenuSearch')?.value||'').toLowerCase();const rows=(DATA.wholesaleMenuItems||[]).filter(x=>[x.name,x.category,x.unitLabel].join(' ').toLowerCase().includes(q));$('wholesaleMenuItemsTable').innerHTML=rows.map(x=>`<tr><td>${esc(x.category)}</td><td><b>${esc(x.name)}</b>${String(x.isHamper).toLowerCase()==='true'?'<div class="field-help">Hamper · packing '+money(x.packingCharge)+'</div>':''}</td><td>${esc(x.unitLabel||'—')}</td><td><b>${money(x.price)}</b></td><td>${String(x.active).toLowerCase()==='false'?'<span class="pill red">Inactive</span>':'<span class="pill green">Active</span>'}</td><td><button class="btn secondary small" onclick="editWholesaleMenuPrice('${esc(x.menuItemId)}')">Edit price</button></td></tr>`).join('')||'<tr><td colspan="6" class="empty">No wholesale menu items found.</td></tr>'}
function renderIngredients(){$('ingredientsTable').innerHTML=DATA.ingredients.map(i=>{let low=Number(i.quantity)<=Number(i.reorderLevel);return `<tr><td><b>${esc(i.name)}</b></td><td>${esc(i.category)}</td><td>${Number(i.quantity)} ${esc(i.unit)}</td><td>${Number(i.reorderLevel)} ${esc(i.unit)}</td><td>${money(i.unitCost)}</td><td>${money(Number(i.quantity)*Number(i.unitCost))}</td><td>${low?'<span class="pill red">Reorder</span>':'<span class="pill green">In stock</span>'}</td></tr>`}).join('')||'<tr><td colspan="7" class="empty">Add ingredients to start tracking stock.</td></tr>'}
function renderRecipes(){$('recipesTable').innerHTML=DATA.recipes.map(r=>`<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.yieldQty)} units</td><td>${esc(r.ingredientsText||'—')}</td><td>${money(r.batchCost)}</td><td>${money(Number(r.batchCost)/Math.max(1,Number(r.yieldQty)))}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No recipes created yet.</td></tr>'}
function renderCustomers(){
  const q=($('customerSearch')?.value||'').toLowerCase();
  const customers=uniqueCustomersForOrder().filter(c=>[c.name,c.phone,c.email].join(' ').toLowerCase().includes(q));
  $('customersTable').innerHTML=customers.map(c=>{
    const phone=normalizeCustomerPhoneClient(c.phone);
    const orders=DATA.orders.filter(o=>normalizeCustomerPhoneClient(o.customerPhone)===phone);
    return `<tr><td><button class="customer-history-link" type="button" onclick="openCustomerHistory('${esc(phone)}')">${esc(c.name||'Unnamed customer')}</button></td><td>${esc(c.phone)}</td><td>${esc(c.email)}</td><td>${orders.length}</td><td>${money(sum(orders.filter(o=>o.status!=='Cancelled'),o=>o.totalAmount))}</td><td><button class="btn secondary small" type="button" onclick="editCustomer('${esc(c.customerId||'')}')">Edit</button></td></tr>`;
  }).join('')||'<tr><td colspan="6" class="empty">No customers added yet.</td></tr>';
}
function editCustomer(customerId){
  const customer=(DATA.customers||[]).find(c=>String(c.customerId)===String(customerId));
  if(!customer)return;
  openModal('Edit customer',[
    {name:'name',label:'Customer name',value:customer.name||'',required:true},
    {name:'phone',label:'Phone number',value:customer.phone||'',required:true},
    {name:'address',label:'Customer address',value:customer.address||'',full:true},
    {name:'email',label:'Email address',value:customer.email||''},
    {name:'notes',label:'Notes',value:customer.notes||'',full:true}
  ],d=>callServer('updateCustomer',[customerId,d]));
}
function openCustomerHistory(phone){
  const key=normalizeCustomerPhoneClient(phone);
  const customer=uniqueCustomersForOrder().find(c=>normalizeCustomerPhoneClient(c.phone)===key);
  if(!customer)return;
  const orders=DATA.orders.filter(o=>normalizeCustomerPhoneClient(o.customerPhone)===key)
    .slice().sort((a,b)=>String(b.orderDate||'').localeCompare(String(a.orderDate||'')));
  const total=sum(orders.filter(o=>o.status!=='Cancelled'),o=>o.totalAmount);
  const paid=sum(orders.filter(o=>o.status!=='Cancelled'),o=>o.amountPaid);
  $('modalTitle').textContent='Customer order history';
  $('modalBody').innerHTML=`
    <div class="customer-history-summary">
      <div><span>Customer</span><strong>${esc(customer.name||'Unnamed customer')}</strong></div>
      <div><span>Phone</span><strong>${esc(customer.phone||'—')}</strong></div>
      <div class="full"><span>Address</span><strong>${esc(customer.address||'No address saved')}</strong></div>
      <div><span>Total orders</span><strong>${orders.length}</strong></div>
      <div><span>Total order value</span><strong>${money(total)}</strong></div>
      <div><span>Amount received</span><strong>${money(paid)}</strong></div>
      <div><span>Outstanding balance</span><strong>${money(Math.max(0,total-paid))}</strong></div>
    </div>
    <div class="customer-history-orders">
      <h4>All orders (${orders.length})</h4>
      ${orders.length?`<div class="table-wrap"><table><thead><tr><th>Order ID</th><th>Order date</th><th>Delivery date</th><th>Items / details</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>${orders.map(o=>`<tr><td><b>${esc(o.orderId)}</b></td><td>${esc(o.orderDate||'—')}</td><td>${esc(o.deliveryDate||'—')}</td><td>${esc(o.cakeDescription||'—')}</td><td>${money(o.totalAmount)}</td><td>${money(o.amountPaid)}</td><td>${money(Math.max(0,Number(o.totalAmount||0)-Number(o.amountPaid||0)))}</td><td>${statusPill(o.status)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="empty">No orders found for this customer yet.</p>'}
    </div>`;
  $('modalSave').style.display='none';
  const cancel=$('modalBackdrop').querySelector('.modal-actions .btn.secondary');
  if(cancel)cancel.textContent='Close';
  $('modalBackdrop').classList.add('show');
}
function renderReports(){
  const range=getDateRange('report');
  if(!range) return;

  const orders=DATA.orders.filter(o=>
    isWithinDateRange(o.orderDate,range)
  );

  const expenses=DATA.expenses.filter(x=>
    isWithinDateRange(x.date,range)
  );

  const validOrders=orders.filter(o=>o.status!=='Cancelled');

  const sales=sum(validOrders,o=>o.totalAmount);
  const cost=sum(expenses,x=>x.amount);

  $('rSales').textContent=money(sales);
  $('rExpenses').textContent=money(cost);
  $('rProfit').textContent=money(sales-cost);
  $('rOrders').textContent=orders.length;

  const start=new Date(range.start+'T00:00:00');
  const end=new Date(range.end+'T00:00:00');
  const months=[];

  const current=new Date(start.getFullYear(),start.getMonth(),1);

  while(current<=end){
    const key=monthKey(localDateKey(current));

    const monthOrders=validOrders.filter(o=>
      isWithinDateRange(o.orderDate,range)&&
      monthKey(o.orderDate)===key
    );

    const monthExpenses=expenses.filter(x=>
      monthKey(x.date)===key
    );

    const s=sum(monthOrders,o=>o.totalAmount);
    const e=sum(monthExpenses,x=>x.amount);

    months.push(`
      <tr>
        <td>${current.toLocaleString('en-IN',{month:'long',year:'numeric'})}</td>
        <td>${money(s)}</td>
        <td>${money(e)}</td>
        <td><b>${money(s-e)}</b></td>
      </tr>
    `);

    current.setMonth(current.getMonth()+1);
  }

  $('reportTable').innerHTML=months.join('');
}
function openModal(title,fields,saveFn){$('modalSave').style.display='';const cancel=$('modalBackdrop').querySelector('.modal-actions .btn.secondary');if(cancel)cancel.textContent='Cancel';$('modalTitle').textContent=title;$('modalBody').innerHTML=`<div class="form-grid">${fields.map(f=>`<div class="field ${f.full?'full':''}"><label>${f.label}</label>${f.type==='select'?`<select name="${f.name}" ${f.required?'required':''}>${f.options.map(x=>`<option ${String(x)===String(f.value)?'selected':''}>${x}</option>`).join('')}</select>`:`<input name="${f.name}" type="${f.type||'text'}" value="${f.value??''}" placeholder="${f.placeholder||''}" ${f.required?'required':''} ${f.step?'step="'+f.step+'"':''}>`}</div>`).join('')}</div>`;$('modalBackdrop').classList.add('show');$('modalSave').onclick=async()=>{let form=$('modalBody'),data={};for(let el of form.querySelectorAll('input,select')){if(!el.reportValidity())return;data[el.name]=el.value}try{await saveFn(data);closeModal();await loadData();toast('Saved successfully.')}catch(e){toast(e.message||String(e))}}}
function closeModal(){$('modalBackdrop').classList.remove('show')}
function normalizeCustomerPhoneClient(value){
  let digits=String(value||'').replace(/\D/g,'');
  if(digits.length===12&&digits.startsWith('91'))digits=digits.slice(2);
  if(digits.length===11&&digits.startsWith('0'))digits=digits.slice(1);
  return digits;
}
function uniqueCustomersForOrder(){
  const byPhone=new Map();
  (DATA.customers||[]).forEach(c=>{
    const phone=normalizeCustomerPhoneClient(c.phone);
    if(!phone)return;
    const current=byPhone.get(phone);
    const score=x=>[x.name,x.address,x.email,x.notes].filter(v=>String(v||'').trim()).length;
    if(!current||score(c)>score(current))byPhone.set(phone,c);
  });
  return [...byPhone.values()].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
}
function openOrderModal(){
  let orderType='normal';
  let available=(DATA.menuItems||[]).filter(x=>String(x.active).toLowerCase()!=='false');
  if(!available.length){toast('No active regular menu items found. Add dishes in the Regular Menu first.');return}
  $('modalSave').style.display='';const modalCancel=$('modalBackdrop').querySelector('.modal-actions .btn.secondary');if(modalCancel)modalCancel.textContent='Cancel';$('modalTitle').textContent='Add new order';
  const knownCustomers=uniqueCustomersForOrder();
  $('modalBody').innerHTML=`<div class="order-mode-switch" style="display:flex;gap:10px;margin-bottom:18px"><button type="button" class="btn" id="regularOrderMode">Regular Order</button><button type="button" class="btn secondary" id="wholesaleOrderMode">Wholesale Order</button></div><div class="form-grid order-customer-grid">
    <div class="field full"><label>Select existing customer</label><select id="orderExistingCustomer"><option value="">＋ New customer / choose existing customer</option>${knownCustomers.map(c=>`<option value="${esc(normalizeCustomerPhoneClient(c.phone))}">${esc(c.name||'Unnamed customer')} — ${esc(c.phone||'No phone')}</option>`).join('')}</select><small class="field-help">Choose a customer to fill in their saved details, or enter a phone number below.</small></div>
    <div class="field"><label>Customer name</label><input id="orderCustomerName" required autocomplete="name"></div>
    <div class="field"><label>Phone number</label><input id="orderCustomerPhone" required inputmode="tel" autocomplete="tel"></div>
    <div class="field full"><label>Customer address</label><textarea id="orderCustomerAddress" rows="2" autocomplete="street-address" placeholder="House / street, area, city, PIN code"></textarea></div>
    <div class="field"><label>Order date</label><input id="orderDate" type="date" value="${today()}" required></div>
    <div class="field"><label>Delivery date</label><input id="deliveryDate" type="date" required></div>
    <div class="field"><label>Order status</label><select id="orderStatus">${['Pending','Confirmed','Preparing','Ready','Delivered','Cancelled'].map(s=>`<option>${s}</option>`).join('')}</select></div>
    <div class="field"><label>Advance received (₹)</label><input id="orderAmountPaid" type="number" min="0" step="0.01" value="0"></div>
    <div class="field full"><label>Design / special instructions</label><textarea id="orderNotes" rows="2"></textarea></div></div>
    <div class="order-items-block"><div class="order-items-heading"><div><h4>Order items</h4><p id="orderMenuHint">Selecting from the Regular Menu.</p></div><button type="button" class="btn secondary small" id="addOrderItem">＋ Add dish</button></div><div id="orderItemRows"></div><div class="order-total-row"><span>Order total</span><strong id="orderTotal">₹0</strong></div></div>`;
  function fillCustomer(customer){
    if(!customer)return;
    $('orderCustomerName').value=customer.name||'';
    $('orderCustomerPhone').value=customer.phone||'';
    $('orderCustomerAddress').value=customer.address||'';
    const key=normalizeCustomerPhoneClient(customer.phone);
    $('orderExistingCustomer').value=key;
  }
  $('orderExistingCustomer').addEventListener('change',e=>{
    const key=e.target.value;
    const customer=knownCustomers.find(c=>normalizeCustomerPhoneClient(c.phone)===key);
    if(customer)fillCustomer(customer);
    else{$('orderCustomerName').value='';$('orderCustomerPhone').value='';$('orderCustomerAddress').value='';}
  });
  $('orderCustomerPhone').addEventListener('input',e=>{
    const key=normalizeCustomerPhoneClient(e.target.value);
    if(key.length>=10){
      const customer=knownCustomers.find(c=>normalizeCustomerPhoneClient(c.phone)===key);
      if(customer)fillCustomer(customer);
    }
  });
  const rows=$('orderItemRows');
  function total(){const n=[...rows.querySelectorAll('.order-item-row')].reduce((s,r)=>s+Number(r.querySelector('.order-price').value||0)*Math.max(1,Number(r.querySelector('.order-qty').value||1)),0);$('orderTotal').textContent=money(n)}
  function addRow(){const row=document.createElement('div');row.className='order-item-row';row.innerHTML=`<div class="field dish-field"><label>Dish</label><select class="order-dish">${available.map(x=>`<option value="${esc(x.menuItemId)}">${esc(x.name)}${x.unitLabel?' · '+esc(x.unitLabel):''}</option>`).join('')}</select></div><div class="field qty-field"><label>Qty</label><input class="order-qty" type="number" min="1" step="1" value="1"></div><div class="field price-field"><label>Unit price</label><input class="order-price" type="number" readonly></div><div class="field line-total-field"><label>Line total</label><output class="order-line-total">₹0</output></div><button type="button" class="remove-order-item" aria-label="Remove dish">×</button>`;rows.appendChild(row);
    const dish=row.querySelector('.order-dish'),qty=row.querySelector('.order-qty');function recalc(){const item=available.find(x=>x.menuItemId===dish.value),price=Number(item?.price??0),q=Math.max(1,Number(qty.value||1));row.querySelector('.order-price').value=price.toFixed(2);row.querySelector('.order-line-total').textContent=money(price*q);total()}dish.addEventListener('change',recalc);qty.addEventListener('input',recalc);row.querySelector('.remove-order-item').addEventListener('click',()=>{row.remove();if(!rows.children.length)addRow();total()});recalc()}
  function setOrderMode(mode){orderType=mode;available=(mode==='wholesale'?DATA.wholesaleMenuItems:DATA.menuItems).filter(x=>String(x.active).toLowerCase()!=='false');if(!available.length){toast('No active '+(mode==='wholesale'?'wholesale':'regular')+' menu items found. Add items in the corresponding menu section.');return} $('regularOrderMode').className=mode==='normal'?'btn':'btn secondary';$('wholesaleOrderMode').className=mode==='wholesale'?'btn':'btn secondary';$('orderMenuHint').textContent=mode==='wholesale'?'Selecting from the separate Wholesale Menu.':'Selecting from the Regular Menu.';rows.innerHTML='';addRow()} $('regularOrderMode').addEventListener('click',()=>setOrderMode('normal'));$('wholesaleOrderMode').addEventListener('click',()=>setOrderMode('wholesale'));$('addOrderItem').addEventListener('click',addRow);addRow();$('modalBackdrop').classList.add('show');
  $('modalSave').onclick=async()=>{const customerName=$('orderCustomerName').value.trim(),customerPhone=$('orderCustomerPhone').value.trim(),orderDate=$('orderDate').value,deliveryDate=$('deliveryDate').value;if(!customerName||!customerPhone||!orderDate||!deliveryDate){toast('Complete customer name, phone and both dates.');return}
    const items = [...rows.querySelectorAll('.order-item-row')].map(r => {
  const menuItemId = r.querySelector('.order-dish').value;

  const menuItem = available.find(
    v => String(v.menuItemId) === String(menuItemId)
  );

  const quantity = Number(r.querySelector('.order-qty').value);
  const unitPrice = Number(menuItem?.price || 0);

  return {
    menuItemId,
    name: menuItem?.name || '',
    quantity,
    unitPrice,
    lineTotal: unitPrice * quantity,
    orderType
  };
});;if(!items.length||items.some(x=>!x.menuItemId||!Number.isInteger(x.quantity)||x.quantity<1)){toast('Select at least one dish and enter a whole-number quantity.');return}
    const totalAmount=items.reduce((s,x)=>{const v=available.find(v=>v.menuItemId===x.menuItemId);return s+Number(v?.price||0)*x.quantity},0),amountPaid=Number($('orderAmountPaid').value||0);if(amountPaid>totalAmount){toast('Advance payment cannot exceed the order total.');return}
    const cakeDescription=items.map(x=>`${x.quantity} × ${available.find(v=>v.menuItemId===x.menuItemId).name}`).join(', '),data={customerName,customerPhone,orderType,customerAddress:$('orderCustomerAddress').value.trim(),orderDate,deliveryDate,status:$('orderStatus').value,amountPaid,notes:$('orderNotes').value.trim(),cakeDescription,totalAmount,itemsJson:JSON.stringify(items)};
    try{await callServer('addOrder',[data]);closeModal();await loadData();toast('Order saved successfully.')}catch(e){toast(e.message||String(e))}}
}
function openMenuItemModal(type='normal'){const wholesale=type==='wholesale';openModal(wholesale?'Add wholesale menu item':'Add regular menu item',[{name:'name',label:'Dish name',required:true},{name:'category',label:'Category',type:'select',options:['Cakes','Muffins','Brownies','Savoury','Christmas specials','Cookies','Chocolates','Extras','Other']},{name:'unitLabel',label:'Serving / pack'},{name:'price',label:wholesale?'Wholesale selling price (₹)':'Regular selling price (₹)',type:'number',step:'0.01',required:true}],d=>callServer(wholesale?'addWholesaleMenuItem':'addMenuItem',[d]))}
function openHamperModal(type='normal'){const wholesale=type==='wholesale',source=wholesale?DATA.wholesaleMenuItems:DATA.menuItems,items=(source||[]).filter(x=>String(x.active).toLowerCase()!=='false'&&String(x.isHamper).toLowerCase()!=='true');if(!items.length){toast('Add items to the '+(wholesale?'wholesale':'regular')+' menu before creating a hamper.');return}const options=items.map(x=>`<option value="${esc(x.menuItemId)}">${esc(x.name)} · ${money(x.price)}</option>`).join('');$('modalSave').style.display='';$('modalTitle').textContent=wholesale?'Create wholesale hamper':'Create regular hamper';$('modalBody').innerHTML=`<div class="form-grid"><div class="field"><label>Hamper name</label><input id="hamperName" required placeholder="e.g. Celebration Hamper"></div><div class="field"><label>Pack / unit label</label><input id="hamperUnit" value="1 hamper"></div></div><div class="order-items-block"><div class="order-items-heading"><div><h4>Hamper contents</h4><p>Select items from the ${wholesale?'Wholesale':'Regular'} Menu.</p></div><button class="btn secondary small" id="addHamperComponent" type="button">＋ Add item</button></div><div id="hamperRows"></div><div class="field" style="max-width:260px;margin-top:14px"><label>Packing charges (₹) — extra</label><input id="hamperPacking" type="number" min="0" step="0.01" value="0"></div><div class="order-total-row"><span>Calculated hamper price including packing</span><strong id="hamperTotal">₹0</strong></div></div>`;const rows=$('hamperRows');function recalc(){let total=0;rows.querySelectorAll('.hamper-component-row').forEach(r=>{const item=items.find(x=>x.menuItemId===r.querySelector('select').value),qty=Math.max(1,Number(r.querySelector('input').value||1));total+=Number(item?.price||0)*qty});$('hamperTotal').textContent=money(total+Number($('hamperPacking').value||0))}function addComponent(){const row=document.createElement('div');row.className='order-item-row hamper-component-row';row.innerHTML=`<div class="field dish-field"><label>Menu item</label><select>${options}</select></div><div class="field qty-field"><label>Qty</label><input type="number" min="1" step="1" value="1"></div><button class="remove-order-item" type="button">×</button>`;rows.appendChild(row);row.querySelector('select').addEventListener('change',recalc);row.querySelector('input').addEventListener('input',recalc);row.querySelector('button').addEventListener('click',()=>{row.remove();if(!rows.children.length)addComponent();recalc()});recalc()}$('addHamperComponent').addEventListener('click',addComponent);$('hamperPacking').addEventListener('input',recalc);addComponent();$('modalBackdrop').classList.add('show');$('modalSave').onclick=async()=>{const components=[...rows.querySelectorAll('.hamper-component-row')].map(r=>({menuItemId:r.querySelector('select').value,quantity:Number(r.querySelector('input').value)}));if(!$('hamperName').value.trim()){toast('Enter a hamper name.');return}if(!components.length||components.some(c=>!Number.isInteger(c.quantity)||c.quantity<1)){toast('Add valid hamper items and quantities.');return}try{await callServer(wholesale?'addWholesaleHamper':'addHamper',[{name:$('hamperName').value.trim(),unitLabel:$('hamperUnit').value.trim()||'1 hamper',packingCharge:Number($('hamperPacking').value||0),components}]);closeModal();await loadData();toast('Hamper created successfully.')}catch(e){toast(e.message||String(e))}}}
function editMenuPrice(id){const item=(DATA.menuItems||[]).find(x=>x.menuItemId===id);if(!item)return;openModal('Update regular menu price',[{name:'price',label:`Regular price for ${item.name} (₹)`,type:'number',step:'0.01',value:item.price,required:true}],d=>callServer('updateMenuItemPrice',[id,d.price]))}
function editWholesaleMenuPrice(id){const item=(DATA.wholesaleMenuItems||[]).find(x=>x.menuItemId===id);if(!item)return;openModal('Update wholesale menu price',[{name:'price',label:`Wholesale price for ${item.name} (₹)`,type:'number',step:'0.01',value:item.price,required:true}],d=>callServer('updateWholesaleMenuItemPrice',[id,d.price]))}
function openExpenseModal(){openModal('Add expense',[{name:'date',label:'Expense date',type:'date',value:today(),required:true},{name:'category',label:'Category',type:'select',options:['Ingredients','Packaging','Rent','Electricity','Salaries','Delivery','Marketing','Equipment','Other']},{name:'description',label:'Description',required:true},{name:'amount',label:'Amount (₹)',type:'number',step:'0.01',required:true},{name:'paymentMethod',label:'Payment method',type:'select',options:['Cash','UPI','Card','Bank transfer','Other']}],d=>callServer('addExpense',[d]))}
function openIngredientModal(){openModal('Add ingredient',[{name:'name',label:'Ingredient name',required:true},{name:'category',label:'Category',type:'select',options:['Dairy','Flour & grains','Sweeteners','Chocolate & cocoa','Fruits','Decorations','Other']},{name:'quantity',label:'Opening quantity',type:'number',step:'0.001',required:true},{name:'unit',label:'Unit',type:'select',options:['kg','g','litre','ml','pieces','packets']},{name:'reorderLevel',label:'Reorder level',type:'number',step:'0.001',value:1},{name:'unitCost',label:'Cost per unit (₹)',type:'number',step:'0.01',value:0}],d=>callServer('addIngredient',[d]))}
function openStockModal(){let opts=DATA.ingredients.map(i=>i.name);if(!opts.length){toast('Add an ingredient first.');return}openModal('Record stock movement',[{name:'ingredientName',label:'Ingredient',type:'select',options:opts},{name:'movementType',label:'Movement',type:'select',options:['Purchase / Add','Usage / Remove','Adjustment']},{name:'quantity',label:'Quantity',type:'number',step:'0.001',required:true},{name:'unitCost',label:'Unit cost (₹) — for purchases',type:'number',step:'0.01',value:0},{name:'date',label:'Date',type:'date',value:today()},{name:'notes',label:'Notes'}],d=>callServer('addStockMovement',[d]))}
function openCustomerModal(){openModal('Add customer',[{name:'name',label:'Customer name',required:true},{name:'phone',label:'Phone number',required:true},{name:'email',label:'Email'},{name:'notes',label:'Notes',full:true}],d=>callServer('addCustomer',[d]))}
function openRecipeModal(){let opts=DATA.ingredients.map(i=>i.name);if(!opts.length){toast('Add ingredients before creating recipes.');return}openModal('Add recipe',[{name:'name',label:'Recipe name',required:true},{name:'yieldQty',label:'Number of cakes / units per batch',type:'number',value:1,required:true},{name:'ingredientsText',label:'Ingredients and quantities (e.g. Flour 500g, sugar 200g)',full:true,required:true}],d=>callServer('addRecipe',[d]))}
async function updateStatus(id,status){try{await callServer('updateOrderStatus',[id,status]);await loadData();if(status==='Delivered')toast('Order marked delivered. Outstanding balance has been moved to paid.');}catch(e){toast(e.message)}}
async function deleteRecord(type,id){if(!confirm('Delete this record? This cannot be undone.'))return;try{await callServer('deleteRecord',[type,id]);await loadData();toast('Record deleted.')}catch(e){toast(e.message)}}
window.addEventListener('load',()=>{
  ['dashboard','report'].forEach(prefix=>{
    const now=new Date();

    $(prefix+'Month').value=monthKey(today());
    $(prefix+'Year').value=now.getFullYear();
    $(prefix+'Start').value=localDateKey(
      new Date(now.getFullYear(),now.getMonth(),1)
    );
    $(prefix+'End').value=today();

    updateDateFilterVisibility(prefix);
  });

  loadData();
});
