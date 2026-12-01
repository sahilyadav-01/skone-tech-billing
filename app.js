const KEY='skoneBillingV1';
let state={customers:[],items:[],invoices:[]};
let storageKey=KEY;
let draft={lines:[]};
let currentLogoData='';
let editingInvoiceId=null;

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const money=n=>'₹'+Number(n||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const save=()=>{localStorage.setItem(storageKey,JSON.stringify(state));window.billingBackend?.saveState(state).catch(error=>toast(`Cloud sync failed: ${error.message}`))};
const toast=t=>{const el=$('#toast');el.textContent=t;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2200)};
const esc=s=>String(s??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const safeLogoSrc=src=>typeof src==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(src.trim())?src.trim():'';

function getActiveBusiness(){
  const comp=window.billingBackend?.company||{};
  return {
    name: comp.name || 'Your Company',
    legal_name: comp.legal_name || comp.name || 'Your Company',
    address: comp.address || '',
    gstin: comp.gstin || '',
    owner: comp.legal_name || comp.name || '',
    phone: comp.phone || '',
    email: comp.email || '',
    invoice_prefix: comp.invoice_prefix || 'INV',
    bank: comp.bank_name || '',
    branch: comp.bank_branch || '',
    account: comp.bank_account || '',
    ifsc: comp.bank_ifsc || '',
    logo: safeLogoSrc(comp.logo_data) || null
  };
}

function updateBrandDisplay(){
  const comp=window.billingBackend?.company||{};
  const brandContainer=$('#brandContainer');
  const logoUrl=safeLogoSrc(comp.logo_data);
  if(brandContainer){
    if(logoUrl){
      brandContainer.innerHTML=`<img id="sidebarLogo" src="${logoUrl}" alt="${esc(comp.name)}" style="max-height:48px;max-width:180px;object-fit:contain;display:block">`;
    }else{
      const isDefaultSkone=(comp.name||'').toLowerCase().includes('sk one');
      if(isDefaultSkone){
        brandContainer.innerHTML=`<img id="sidebarLogo" src="assets/skone-logo.webp" alt="${esc(comp.name)}" style="max-height:48px;max-width:180px;object-fit:contain;display:block">`;
      }else{
        const initials=(comp.name||'CO').split(' ').map(w=>w[0]).filter(Boolean).slice(0,2).join('').toUpperCase();
        brandContainer.innerHTML=`
          <div class="brand-mark">${esc(initials)}</div>
          <div>
            <strong>${esc(comp.name||'Company')}</strong>
            <span>Workspace</span>
          </div>
        `;
      }
    }
  }
  const preview=$('#companyLogoPreview');
  if(preview&&!currentLogoData){
    preview.src=logoUrl||'assets/skone-logo.webp';
  }
  $('#companyName').textContent=comp.name||'Company workspace';
  const activeView=$('.view.active')?.id;
  if(activeView==='dashboard'){
    $('#pageTitle').textContent=comp.name||'Your company';
  }
}

function showView(id){
  $$('.view').forEach(v=>v.classList.toggle('active',v.id===id));
  $$('.nav-item').forEach(v=>v.classList.toggle('active',v.dataset.view===id));
  const company=window.billingBackend?.company?.name||'Your company';
  const titles={
    dashboard:['OVERVIEW',company],
    invoice:['CREATE','New invoice'],
    invoices:['RECORDS','Invoices'],
    customers:['DIRECTORY','Customers'],
    items:['CATALOGUE','Items & services'],
    company:['SETTINGS','Company profile'],
    privacy:['LEGAL & TRUST','Privacy Policy & Data Security']
  };
  $('#eyebrow').textContent=titles[id][0];
  $('#pageTitle').textContent=titles[id][1];
  $('.sidebar').classList.remove('open');
  if(id==='invoice')initInvoice();
  if(id==='invoices')renderInvoices();
  if(id==='customers')renderCustomers();
  if(id==='items')renderItems();
  if(id==='company')renderCompanyProfile();
}

$$('.nav-item').forEach(b=>b.onclick=()=>showView(b.dataset.view));
$$('[data-open-invoice]').forEach(b=>b.onclick=()=>showView('invoice'));
$$('[data-view-link]').forEach(b=>b.onclick=()=>showView(b.dataset.viewLink));
$('#menuBtn').onclick=()=>$('.sidebar').classList.toggle('open');
$('#today').textContent=new Date().toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'});

function invoiceNumber(){
  const prefix=(window.billingBackend?.company?.invoice_prefix||'INV').replace(/[^A-Z0-9-]/gi,'').toUpperCase();
  const base=`${prefix}-${new Date().getFullYear()}-`;
  const highest=state.invoices.reduce((max,invoice)=>{
    if(!String(invoice.number||'').startsWith(base))return max;
    const sequence=Number(String(invoice.number).slice(base.length));
    return Number.isInteger(sequence)?Math.max(max,sequence):max;
  },0);
  return `${base}${String(highest+1).padStart(4,'0')}`;
}

function todayInputValue(){
  const now=new Date();
  now.setMinutes(now.getMinutes()-now.getTimezoneOffset());
  return now.toISOString().slice(0,10);
}

function displayDate(value){
  if(!value)return '-';
  const date=new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())?'-':date.toLocaleDateString('en-GB');
}

function invoiceBillingPeriod(invoice){
  const start=invoice.billingPeriodStart||invoice.date;
  const end=invoice.billingPeriodEnd||start;
  return `${displayDate(start)} to ${displayDate(end)}`;
}

function serviceDate(value,compactMonth=false){
  if(!value)return '-';
  const date=new Date(`${value}T00:00:00`);
  if(Number.isNaN(date.getTime()))return '-';
  const day=String(date.getDate()).padStart(2,'0');
  const month=date.toLocaleDateString('en-GB',{month:'short'});
  return compactMonth?`${day}${month} ${date.getFullYear()}`:`${day} ${month} ${date.getFullYear()}`;
}

function servicePeriodLabel(invoice){
  const start=invoice.billingPeriodStart||invoice.date;
  const end=invoice.billingPeriodEnd||start;
  return `From  ${serviceDate(start,true)} to ${serviceDate(end)}`;
}

function billingPeriodDays(invoice){
  const start=new Date(`${invoice.billingPeriodStart||invoice.date}T00:00:00`);
  const end=new Date(`${invoice.billingPeriodEnd||invoice.billingPeriodStart||invoice.date}T00:00:00`);
  if(Number.isNaN(start.getTime())||Number.isNaN(end.getTime()))return 1;
  return Math.max(1,Math.round((end-start)/86400000)+1);
}

function pdfLineDescription(invoice,item){
  let description=String(item.description||'Item / service').trim();
  const place=String(invoice.place||'').trim();
  if(place&&!description.toLowerCase().includes(place.toLowerCase()))description+=` for ${place}`;
  const start=invoice.billingPeriodStart||invoice.date;
  const end=invoice.billingPeriodEnd||start;
  const period=`${displayDate(start).replaceAll('/','-')} to ${displayDate(end).replaceAll('/','-')}(${billingPeriodDays(invoice)} days)`;
  if(!description.includes(displayDate(start).replaceAll('/','-'))&&!/\(\d+\s*days?\)/i.test(description))description+=`  ${period}`;
  return description;
}

function validateBillingDates(){
  const billDate=$('#invoiceDate').value;
  const start=$('#billingPeriodStart').value;
  const end=$('#billingPeriodEnd').value;
  if(!billDate||!start||!end){toast('Bill Date and Billing Period are required');return false}
  if(start>end){toast('Billing Period End cannot be before Start');return false}
  return true;
}

function syncBillingPeriodBounds(){
  const start=$('#billingPeriodStart'),end=$('#billingPeriodEnd');
  end.min=start.value;
  start.max=end.value;
}

function initInvoice(){
  editingInvoiceId=null;
  draft={lines:[]};
  $('#saveInvoice').textContent='Save invoice';
  $('#invoiceNo').value=invoiceNumber();
  const today=todayInputValue();
  $('#invoiceDate').value=today;
  $('#billingPeriodStart').value=today;
  $('#billingPeriodEnd').value=today;
  $('#placeSupply').value='';
  $('#paymentStatus').value='Pending';
  $('#invoiceNotes').value='';
  syncBillingPeriodBounds();
  $('#invoiceCustomer').innerHTML=state.customers.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('');
  const firstItem=state.items[0];
  draft.lines=[{
    id:crypto.randomUUID(),
    itemId:firstItem?.id||'',
    description:firstItem?.name||'Item / Service',
    qty:1,
    rate:firstItem?.rate??0,
    tax:firstItem?.tax??18,
    discount:0
  }];
  renderLines();
}

const GST_SLABS=[0,5,12,18,28];

function renderLines(){
  const host=$('#lineItems');
  host.innerHTML=draft.lines.map((l,i)=>{
    const taxVal=Number(l.tax??18);
    const slabs=GST_SLABS.includes(taxVal)?GST_SLABS:[...GST_SLABS,taxVal].sort((a,b)=>a-b);
    return `<div class="line-item" data-id="${l.id}"><div><small>Item / service</small><select data-k="itemId"><option value="">Custom item</option>${state.items.map(x=>`<option value="${x.id}" ${x.id===l.itemId?'selected':''}>${esc(x.name)}</option>`).join('')}</select><small class="description-label">Description</small><input data-k="description" type="text" value="${esc(l.description||'')}" placeholder="Type service description" autocomplete="off"></div><div><small>Qty</small><input data-k="qty" type="number" min="1" value="${l.qty}"></div><div><small>Rate</small><input data-k="rate" type="number" min="0" value="${l.rate}"></div><div><small>Disc. %</small><input data-k="discount" type="number" min="0" max="100" value="${l.discount}"></div><div><small>GST %</small><select data-k="tax">${slabs.map(s=>`<option value="${s}" ${s===taxVal?'selected':''}>${s}%</option>`).join('')}</select></div><div class="line-total"><small>Total</small><input readonly value="${money(lineCalc(l).total)}"></div><button class="remove-line" title="Remove">×</button></div>`;
  }).join('');
  host.querySelectorAll('input[data-k],select[data-k]').forEach(el=>el.onchange=()=>{
    const row=el.closest('.line-item');
    const line=draft.lines.find(x=>x.id===row.dataset.id);
    let val=(el.type==='number'||el.dataset.k==='tax')?Number(el.value):el.value;
    if(el.dataset.k==='qty')val=Math.max(1,Number.isFinite(val)?val:1);
    if(el.dataset.k==='rate')val=Math.max(0,Number.isFinite(val)?val:0);
    if(el.dataset.k==='discount')val=Math.min(100,Math.max(0,Number.isFinite(val)?val:0));
    line[el.dataset.k]=val;
    if(el.dataset.k==='itemId'&&el.value){
      const item=state.items.find(x=>x.id===el.value);
      if(item)Object.assign(line,{description:item.name,rate:Math.max(0,Number(item.rate)||0),tax:Number(item.tax??18)});
    }
    renderLines();
  });
  host.querySelectorAll('.remove-line').forEach(b=>b.onclick=()=>{
    if(draft.lines.length===1)return toast('At least one item is required');
    draft.lines=draft.lines.filter(x=>x.id!==b.closest('.line-item').dataset.id);
    renderLines();
  });
  calcTotals();
}

function lineCalc(l){
  const base=Number(l.qty)*Number(l.rate),discount=base*Number(l.discount||0)/100,tax=(base-discount)*Number(l.tax||0)/100;
  return{base,discount,tax,total:base-discount+tax};
}

function calcTotals(){
  const x=draft.lines.reduce((a,l)=>{
    const c=lineCalc(l);
    a.subtotal+=c.base;
    a.discount+=c.discount;
    a.tax+=c.tax;
    a.total+=c.total;
    return a;
  },{subtotal:0,discount:0,tax:0,total:0});
  draft.totals=x;
  $('#sumSubtotal').textContent=money(x.subtotal);
  $('#sumDiscount').textContent='− '+money(x.discount);
  $('#sumTax').textContent=money(x.tax);
  $('#sumGrand').textContent=money(x.total);
}

$('#addLine').onclick=()=>{
  draft.lines.push({id:crypto.randomUUID(),itemId:'',description:'Custom item',qty:1,rate:0,tax:18,discount:0});
  renderLines();
};

$('#saveInvoice').onclick=()=>{
  if(!validateBillingDates())return;
  const invNo=$('#invoiceNo').value.trim();
  if(!invNo)return toast('Invoice number is required');
  if(state.invoices.some(x=>x.id!==editingInvoiceId&&String(x.number||'').trim().toLowerCase()===invNo.toLowerCase())){
    return toast(`Invoice number "${invNo}" already exists`);
  }
  if(draft.lines.some(l=>Number(l.qty)<1||Number(l.rate)<0||Number(l.discount||0)<0||Number(l.discount||0)>100)){
    return toast('Check line items: Qty >= 1, Rate >= 0, Discount 0-100%');
  }
  if(!draft.lines.some(l=>Number(l.rate)>0))return toast('Add an item with a price');
  const custId=$('#invoiceCustomer').value||state.customers[0]?.id;
  const existingIndex=editingInvoiceId?state.invoices.findIndex(invoice=>invoice.id===editingInvoiceId):-1;
  const inv={
    id:existingIndex>=0?editingInvoiceId:crypto.randomUUID(),
    number:invNo,
    date:$('#invoiceDate').value,
    billingPeriodStart:$('#billingPeriodStart').value,
    billingPeriodEnd:$('#billingPeriodEnd').value,
    customerId:custId,
    place:$('#placeSupply').value.trim(),
    status:$('#paymentStatus').value,
    notes:$('#invoiceNotes').value,
    lines:draft.lines.map(line=>({...line})),
    totals:{...draft.totals}
  };
  if(existingIndex>=0)state.invoices[existingIndex]=inv;
  else state.invoices.unshift(inv);
  save();
  const updated=existingIndex>=0;
  editingInvoiceId=null;
  draft={lines:[]};
  toast(updated?'Invoice updated successfully':'Invoice saved successfully');
  renderDashboard();
  showView('invoices');
};

$('#billingPeriodStart').onchange=()=>{
  const start=$('#billingPeriodStart').value,end=$('#billingPeriodEnd');
  if(start&&(!end.value||end.value<start))end.value=start;
  syncBillingPeriodBounds();
};
$('#billingPeriodEnd').onchange=syncBillingPeriodBounds;

$('#printDraft').onclick=()=>{
  if(!validateBillingDates())return;
  window.print();
};

function resetCustomerForm(){
  const form=$('#customerForm');
  if(!form)return;
  form.reset();
  const editId=$('#editCustomerId');
  if(editId)editId.value='';
  const title=$('#customerFormTitle');
  if(title)title.textContent='Add customer';
  const subtitle=$('#customerFormSubtitle');
  if(subtitle)subtitle.textContent='Save details for faster invoicing.';
  const btn=$('#saveCustomerBtn');
  if(btn)btn.textContent='Save customer';
  const cancelBtn=$('#cancelCustomerEditBtn');
  if(cancelBtn)cancelBtn.style.display='none';
  $$('#customerList .list-row').forEach(r=>{
    r.style.background='';
    r.style.borderRadius='';
  });
}

function editCustomer(id){
  const c=state.customers.find(x=>x.id===id);
  if(!c)return;
  $('#editCustomerId').value=c.id;
  $('#customerName').value=c.name||'';
  $('#customerPhone').value=c.phone||'';
  $('#customerGstin').value=c.gstin||'';
  $('#customerAddress').value=c.address||'';
  $('#customerFormTitle').textContent='Edit customer';
  $('#customerFormSubtitle').textContent=`Editing details for ${c.name}`;
  $('#saveCustomerBtn').textContent='Update customer';
  const cancelBtn=$('#cancelCustomerEditBtn');
  if(cancelBtn)cancelBtn.style.display='inline-block';
  renderCustomers();
  $('#customerForm').scrollIntoView({behavior:'smooth',block:'nearest'});
  $('#customerName').focus();
}

$('#customerForm').onsubmit=e=>{
  e.preventDefault();
  const editId=$('#editCustomerId')?.value;
  const name=$('#customerName').value.trim();
  const phone=$('#customerPhone').value.trim();
  const gstin=$('#customerGstin').value.trim().toUpperCase();
  const address=$('#customerAddress').value.trim();

  if(!name)return toast('Customer name is required');

  if(editId){
    const c=state.customers.find(x=>x.id===editId);
    if(c){
      c.name=name;
      c.phone=phone;
      c.gstin=gstin;
      c.address=address;
      toast('Customer updated successfully');
    }
  }else{
    state.customers.push({
      id:crypto.randomUUID(),
      name,
      phone,
      gstin,
      address
    });
    toast('Customer saved');
  }
  save();
  resetCustomerForm();
  renderCustomers();
  renderDashboard();
};

const cancelCustBtn=$('#cancelCustomerEditBtn');
if(cancelCustBtn)cancelCustBtn.onclick=()=>resetCustomerForm();

function renderCustomers(){
  const h=$('#customerList');
  if(!h)return;
  const activeEditId=$('#editCustomerId')?.value;
  h.innerHTML=state.customers.length?state.customers.map(c=>{
    const details=[c.phone, c.gstin, c.address].filter(Boolean).join(' • ') || 'No contact details';
    const isEditing=activeEditId===c.id;
    return `<div class="list-row" style="${isEditing?'background:#ecfdf5;border-radius:10px;padding-left:12px;padding-right:12px;border:1px solid #a7f3d0;':''}">
      <div style="min-width:0;flex:1;padding-right:12px">
        <strong>${esc(c.name)}${isEditing?' <span class="badge paid" style="font-size:9px;padding:2px 7px">Editing</span>':''}</strong>
        <small style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(details)}</small>
      </div>
      <div class="row-actions">
        <button type="button" class="mini-btn edit-btn" data-edit-customer="${c.id}" title="Edit customer details">Edit</button>
        <button type="button" class="mini-btn danger" data-del-customer="${c.id}" title="Delete customer">Delete</button>
      </div>
    </div>`;
  }).join(''):'<div class="empty-state">No customers saved</div>';

  $$('[data-edit-customer]').forEach(b=>b.onclick=()=>editCustomer(b.dataset.editCustomer));

  $$('[data-del-customer]').forEach(b=>b.onclick=()=>{
    if(state.customers.length===1)return toast('Keep at least one customer');
    const delId=b.dataset.delCustomer;
    const linkedCount=state.invoices.filter(inv=>inv.customerId===delId).length;
    if(linkedCount>0&&!window.confirm(`This customer has ${linkedCount} existing invoice(s). Delete customer anyway?`)){
      return;
    }
    if($('#editCustomerId')?.value===delId){
      resetCustomerForm();
    }
    state.customers=state.customers.filter(c=>c.id!==delId);
    save();
    renderCustomers();
    renderDashboard();
    toast('Customer deleted');
  });

  if($('#invoiceCustomer')){
    const currentVal=$('#invoiceCustomer').value;
    $('#invoiceCustomer').innerHTML=state.customers.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('');
    if(currentVal)$('#invoiceCustomer').value=currentVal;
  }
}

$('#itemForm').onsubmit=e=>{
  e.preventDefault();
  state.items.push({
    id:crypto.randomUUID(),
    name:$('#itemName').value.trim(),
    rate:Number($('#itemRate').value),
    tax:Number($('#itemTax').value)
  });
  save();
  e.target.reset();
  renderItems();
  toast('Item saved');
};

function renderItems(){
  const h=$('#itemList');
  h.innerHTML=state.items.length?state.items.map(x=>`<div class="list-row"><div><strong>${esc(x.name)}</strong><small>${x.tax}% GST</small></div><div class="row-actions"><b>${money(x.rate)}</b><button class="mini-btn" data-del-item="${x.id}">Delete</button></div></div>`).join(''):'<div class="empty-state">No items saved in this catalogue</div>';
  $$('[data-del-item]').forEach(b=>b.onclick=()=>{
    state.items=state.items.filter(x=>x.id!==b.dataset.delItem);
    save();
    renderItems();
  });
}

function badge(s){
  return `<span class="badge ${s.toLowerCase().replaceAll(' ','-')}">${s}</span>`;
}

function renderInvoices(filter=''){
  const h=$('#invoiceList'),list=state.invoices.filter(i=>{
    const c=state.customers.find(x=>x.id===i.customerId);
    return (i.number+' '+(c?.name||'')).toLowerCase().includes(filter.toLowerCase());
  });
  h.className=list.length?'':'empty-state';
  h.innerHTML=list.length?`<table class="invoice-table"><thead><tr><th>INVOICE</th><th>CUSTOMER</th><th>DATE</th><th>AMOUNT</th><th>STATUS</th><th></th></tr></thead><tbody>${list.map(i=>{
    const c=state.customers.find(x=>x.id===i.customerId);
    return `<tr><td><b>${esc(i.number)}</b></td><td>${esc(c?.name||'Unknown')}</td><td>${new Date(i.date+'T00:00:00').toLocaleDateString('en-IN')}</td><td><b>${money(i.totals.total)}</b></td><td>${badge(i.status)}</td><td><div class="invoice-actions"><button class="mini-btn" data-status="${i.id}">Mark paid</button><button class="mini-btn" data-edit-invoice="${i.id}">Edit</button><button class="mini-btn" data-print="${i.id}">Print</button><button class="mini-btn danger" data-delete-invoice="${i.id}">Delete</button></div></td></tr>`;
  }).join('')}</tbody></table>`:'<b>No matching invoices</b><span>Create an invoice for this company to get started.</span>';
  $$('[data-status]').forEach(b=>b.onclick=()=>{
    const i=state.invoices.find(x=>x.id===b.dataset.status);
    i.status='Paid';
    save();
    renderInvoices($('#invoiceSearch').value);
    renderDashboard();
    toast('Marked as paid');
  });
  $$('[data-edit-invoice]').forEach(b=>b.onclick=()=>editInvoice(b.dataset.editInvoice));
  $$('[data-delete-invoice]').forEach(b=>b.onclick=()=>deleteInvoice(b.dataset.deleteInvoice));
  $$('[data-print]').forEach(b=>b.onclick=()=>printInvoice(b.dataset.print));
}

$('#invoiceSearch').oninput=e=>renderInvoices(e.target.value);

function editInvoice(id){
  const invoice=state.invoices.find(item=>item.id===id);
  if(!invoice)return toast('Invoice not found');
  showView('invoice');
  editingInvoiceId=id;
  $('#invoiceNo').value=invoice.number;
  $('#invoiceDate').value=invoice.date||todayInputValue();
  $('#billingPeriodStart').value=invoice.billingPeriodStart||invoice.date||todayInputValue();
  $('#billingPeriodEnd').value=invoice.billingPeriodEnd||invoice.billingPeriodStart||invoice.date||todayInputValue();
  $('#invoiceCustomer').value=invoice.customerId||'';
  $('#placeSupply').value=invoice.place||'';
  $('#paymentStatus').value=invoice.status||'Pending';
  $('#invoiceNotes').value=invoice.notes||'';
  draft={
    lines:(invoice.lines||[]).map(line=>({...line,id:line.id||crypto.randomUUID()})),
    totals:{...(invoice.totals||{})}
  };
  if(!draft.lines.length)draft.lines=[{id:crypto.randomUUID(),itemId:'',description:'Item / Service',qty:1,rate:0,tax:18,discount:0}];
  syncBillingPeriodBounds();
  renderLines();
  $('#saveInvoice').textContent='Update invoice';
  $('#eyebrow').textContent='EDIT';
  $('#pageTitle').textContent=`Edit ${invoice.number}`;
}

function deleteInvoice(id){
  const invoice=state.invoices.find(item=>item.id===id);
  if(!invoice)return toast('Invoice not found');
  if(!window.confirm(`Delete invoice ${invoice.number}? This cannot be undone.`))return;
  state.invoices=state.invoices.filter(item=>item.id!==id);
  save();
  renderInvoices($('#invoiceSearch').value);
  renderDashboard();
  toast('Invoice deleted');
}

function printInvoice(id){
  const i=state.invoices.find(x=>x.id===id),c=state.customers.find(x=>x.id===i.customerId),w=window.open('','_blank');
  if(!w)return toast('Popup blocked. Please allow popups to print.');
  w.opener=null;
  const biz=getActiveBusiness();
  const logoHtml=biz.logo
    ? `<img src="${biz.logo}" alt="${esc(biz.name)}" style="max-height:55px;max-width:180px;object-fit:contain;margin-bottom:8px;display:block">`
    : `<div class="brand" style="font-size:22px;margin-bottom:8px">${esc(biz.name)}</div>`;
  w.document.write(`<!doctype html><html><head><title>${esc(i.number)}</title><style>
    body{font:14px Arial,sans-serif;color:#0f382a;padding:40px;max-width:800px;margin:auto}
    header{display:flex;justify-content:space-between;border-bottom:3px solid #059669;padding-bottom:20px;gap:20px}
    .brand{font-size:24px;font-weight:bold;color:#059669}
    .provider-details{font-size:12px;color:#333;margin-top:6px;line-height:1.5}
    table{width:100%;border-collapse:collapse;margin:30px 0}
    th,td{padding:11px;text-align:left;border-bottom:1px solid #ddd}
    th{background:#ecfdf5;color:#065f46}
    .right{text-align:right}
    .total{font-size:22px;color:#059669}
    .bank-box{background:#f4faf6;border:1px solid #dcf0e4;border-radius:8px;padding:12px 16px;margin:24px 0;font-size:12px}
    .bank-box h4{margin:0 0 8px;color:#059669;font-size:12px;text-transform:uppercase;letter-spacing:.8px}
    .bank-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
    footer{margin-top:30px;color:#68756f;text-align:center;font-size:12px;border-top:1px solid #eee;padding-top:15px}
  </style></head><body>
    <header>
      <div>
        ${logoHtml}
        <strong style="font-size:15px">${esc(biz.legal_name||biz.name)}</strong>
        <div class="provider-details">
          ${biz.address ? `<div>${esc(biz.address)}</div>` : ''}
          <div>${biz.gstin ? `<b>GSTIN:</b> ${esc(biz.gstin)} ` : ''}${biz.phone ? `• <b>Phone:</b> ${esc(biz.phone)} ` : ''}${biz.email ? `• <b>Email:</b> ${esc(biz.email)}` : ''}</div>
        </div>
      </div>
      <div class="right">
        <h2>TAX INVOICE</h2>
        <b>${esc(i.number)}</b><br>
        Date: ${new Date(i.date+'T00:00:00').toLocaleDateString('en-IN')}
      </div>
    </header>
    <div style="margin-top:20px">
      <h3>Bill to</h3>
      <b>${esc(c?.name||'Customer')}</b>
      <p style="margin:4px 0">${esc(c?.address||'')}<br>${esc(c?.phone||'')} ${c?.gstin?'• GSTIN: '+esc(c.gstin):''}</p>
    </div>
    <table>
      <thead>
        <tr><th>Item / service</th><th>Qty</th><th>Rate</th><th>GST</th><th class="right">Amount</th></tr>
      </thead>
      <tbody>
        ${i.lines.map(l=>`<tr><td>${esc(l.description)}</td><td>${l.qty}</td><td>${money(l.rate)}</td><td>${l.tax}%</td><td class="right">${money(lineCalc(l).total)}</td></tr>`).join('')}
      </tbody>
    </table>
    <div class="right">
      <p>Subtotal: ${money(i.totals.subtotal)}<br>Discount: ${money(i.totals.discount)}<br>GST: ${money(i.totals.tax)}</p>
      <h2 class="total">Total: ${money(i.totals.total)}</h2>
      <p>Status: <b>${esc(i.status)}</b></p>
    </div>
    ${(biz.bank || biz.account) ? `
    <div class="bank-box">
      <h4>Bank Details</h4>
      <div class="bank-grid">
        <div><b>Bank Name:</b> ${esc(biz.bank||'-')}</div>
        <div><b>Branch:</b> ${esc(biz.branch||'-')}</div>
        <div><b>Account Number:</b> ${esc(biz.account||'-')}</div>
        <div><b>IFSC Code:</b> ${esc(biz.ifsc||'-')}</div>
      </div>
    </div>` : ''}
    <footer>${esc(i.notes||`Thank you for choosing ${biz.name}.`)}</footer>
  </body></html>`);
  w.document.close();
  setTimeout(()=>w.print(),300);
}

function renderDashboard(){
  const total=state.invoices.reduce((a,i)=>a+i.totals.total,0),pending=state.invoices.filter(i=>i.status!=='Paid'),month=new Date().toISOString().slice(0,7),monthInv=state.invoices.filter(i=>i.date.startsWith(month));
  $('#totalRevenue').textContent=money(total);
  $('#pendingRevenue').textContent=money(pending.reduce((a,i)=>a+i.totals.total,0));
  $('#pendingCount').textContent=`${pending.length} unpaid invoice${pending.length===1?'':'s'}`;
  $('#customerCount').textContent=state.customers.length;
  $('#monthRevenue').textContent=money(monthInv.reduce((a,i)=>a+i.totals.total,0));
  $('#monthCount').textContent=`${monthInv.length} invoice${monthInv.length===1?'':'s'} issued`;
  const h=$('#recentInvoices');
  if(!state.invoices.length){
    h.className='empty-state';
    h.innerHTML='<b>No invoices yet</b><span>Create an invoice for this company and it will appear here.</span>';
  }else{
    h.className='card-list';
    h.innerHTML=state.invoices.slice(0,5).map(i=>{
      const c=state.customers.find(x=>x.id===i.customerId);
      return `<div class="list-row"><div><strong>${esc(i.number)} · ${esc(c?.name||'Customer')}</strong><small>${new Date(i.date+'T00:00:00').toLocaleDateString('en-IN')}</small></div><div class="row-actions">${badge(i.status)}<b>${money(i.totals.total)}</b></div></div>`;
    }).join('');
  }
}

function numberWords(value){
  const ones=['Zero','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
  const tens=['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  const underThousand=n=>{const out=[];if(n>=100){out.push(ones[Math.floor(n/100)],'Hundred');n%=100}if(n>=20){out.push(tens[Math.floor(n/10)]);n%=10}if(n)out.push(ones[n]);return out.join(' ')};
  let n=Math.round(Number(value)||0);if(!n)return 'Rupees Zero Only';const out=[];
  [[10000000,'Crore'],[100000,'Lakh'],[1000,'Thousand']].forEach(([d,label])=>{if(n>=d){const q=Math.floor(n/d);n%=d;out.push(underThousand(q),label)}});
  if(n)out.push(underThousand(n));return `Rupees ${out.join(' ')} Only`;
}

async function getLogoImageInfo(logoUrl){
  return new Promise(resolve=>{
    const img=new Image();
    img.onload=()=>{
      const maxW=54,maxH=22;
      let w=img.naturalWidth||100,h=img.naturalHeight||40;
      const ratio=Math.min(maxW/w,maxH/h);
      resolve({url:logoUrl,width:w*ratio,height:h*ratio});
    };
    img.onerror=()=>resolve({url:logoUrl,width:54,height:21});
    img.src=logoUrl;
  });
}

function currentDraftInvoice(){
  calcTotals();
  return {
    number:$('#invoiceNo').value,
    date:$('#invoiceDate').value,
    billingPeriodStart:$('#billingPeriodStart').value,
    billingPeriodEnd:$('#billingPeriodEnd').value,
    place:$('#placeSupply').value.trim(),
    status:$('#paymentStatus').value,
    notes:$('#invoiceNotes').value,
    lines:draft.lines.map(x=>({...x})),
    totals:{...draft.totals}
  };
}

async function downloadInvoicePdf(invoice,customer){
  if(!window.jspdf?.jsPDF)return toast('PDF library could not load. Check your internet connection.');
  if(!invoice.lines?.some(line=>Number(line.rate)>0))return toast('Add an item with a price');
  const {jsPDF}=window.jspdf,doc=new jsPDF({unit:'mm',format:'a4'});
  const navy=[24,58,112],ink=[15,23,42],muted=[100,116,139],line=[203,213,225],soft=[241,245,249];
  const left=14,right=196,fullW=right-left;
  const biz=getActiveBusiness();
  const inr=n=>'INR '+Number(n||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const wrapped=(text,width)=>doc.splitTextToSize(String(text||''),width);
  let y=15;

  // Header
  if(biz.logo){
    try{
      const logoInfo=await getLogoImageInfo(biz.logo);
      doc.addImage(logoInfo.url,'PNG',left,y-3,logoInfo.width,logoInfo.height);
      const textX=left+logoInfo.width+4;
      doc.setTextColor(...ink);doc.setFont('helvetica','bold');doc.setFontSize(16);doc.text(biz.name.toUpperCase(),textX,y+5);
      doc.setTextColor(...muted);doc.setFont('helvetica','normal');doc.setFontSize(8.5);doc.text('Technical & On-Site Engineering Support Services',textX,y+11);
    }catch{
      doc.setTextColor(...ink);doc.setFont('helvetica','bold');doc.setFontSize(18);doc.text(biz.name.toUpperCase(),left,y+5);
      doc.setTextColor(...muted);doc.setFont('helvetica','normal');doc.setFontSize(8.5);doc.text('Technical & On-Site Engineering Support Services',left,y+11);
    }
  }else{
    doc.setTextColor(...ink);doc.setFont('helvetica','bold');doc.setFontSize(18);doc.text(biz.name.toUpperCase(),left,y+5);
    doc.setTextColor(...muted);doc.setFont('helvetica','normal');doc.setFontSize(8.5);doc.text('Technical & On-Site Engineering Support Services',left,y+11);
  }
  doc.setTextColor(...navy);doc.setFont('helvetica','bold');doc.setFontSize(18);doc.text('TAX INVOICE',right,y+4,{align:'right'});
  doc.setTextColor(...muted);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.text('ORIGINAL FOR RECIPIENT',right,y+10,{align:'right'});
  y=34;
  doc.setDrawColor(...line);doc.setLineWidth(0.4);doc.line(left,y,right,y);
  y+=5;

  // 3-Column Info Grid
  const col1W=60,col2W=60,col3W=fullW-col1W-col2W;
  const x1=left,x2=left+col1W,x3=x2+col2W;
  doc.setFillColor(...soft);doc.setDrawColor(...line);
  doc.rect(left,y,fullW,8,'FD');
  doc.setFont('helvetica','bold');doc.setFontSize(7.5);doc.setTextColor(...navy);
  doc.text('PROVIDER DETAILS',x1+3,y+5.3);
  doc.text('BILL TO (CUSTOMER DETAILS)',x2+3,y+5.3);
  doc.text('INVOICE & SUPPLY METADATA',x3+3,y+5.3);

  const bodyY=y+8;
  doc.setFontSize(8);
  const drawBlock=(x,w,entries)=>{
    let cy=bodyY+5.5;
    entries.forEach(({label,value,bold,gap=4.3})=>{
      const lines=wrapped(label?`${label} ${value}`:value,w-6);
      doc.setFont('helvetica',bold?'bold':'normal');
      doc.setTextColor(...ink);
      doc.text(lines,x+3,cy);
      cy+=lines.length*3.8+(gap-3.8);
    });
    return cy-bodyY+2;
  };

  const h1=drawBlock(x1,col1W,[
    {value:biz.owner||biz.name,bold:true,gap:4.5},
    {value:biz.address||'-',gap:4.5},
    {label:'GSTIN/UIN:',value:biz.gstin||'-',gap:4.2},
    {label:'Contact:',value:biz.owner||biz.name,gap:4.2},
    {label:'Phone:',value:biz.phone||'-',gap:4.2},
    ...(biz.email?[{label:'Email:',value:biz.email,gap:4.2}]:[])
  ]);
  const h2=drawBlock(x2,col2W,[
    {value:customer?.name||'Customer',bold:true,gap:4.8},
    {value:customer?.address||'-',gap:4.8},
    {label:'GSTIN:',value:customer?.gstin||'-',gap:4.4},
    {label:'Phone:',value:customer?.phone||'-',gap:4.4}
  ]);
  const h3=drawBlock(x3,col3W,[
    {label:'Invoice No.:',value:invoice.number||'-',gap:4.4},
    {label:'Bill Date:',value:displayDate(invoice.date),gap:4.4},
    {label:'Billing Period:',value:invoiceBillingPeriod(invoice),gap:4.4},
    {label:'Payment Terms:',value:'Due upon receipt',gap:4.4},
    {label:'Place of Supply:',value:invoice.place||'-',gap:4.4}
  ]);
  const boxH=Math.max(h1,h2,h3,32);
  doc.setDrawColor(...line);
  doc.rect(left,bodyY,fullW,boxH);
  doc.line(x2,y,x2,bodyY+boxH);
  doc.line(x3,y,x3,bodyY+boxH);
  y=bodyY+boxH+6;

  // Line Items Table
  const tCols=[left,left+10,left+42,left+114,left+130,left+158,right];
  doc.setFillColor(...navy);doc.rect(left,y,fullW,9,'F');
  doc.setTextColor(255,255,255);doc.setFont('helvetica','bold');doc.setFontSize(8);
  doc.text('#',(tCols[0]+tCols[1])/2,y+6,{align:'center'});
  doc.text('Service Period',tCols[1]+3,y+6);
  doc.text('Description of Services',tCols[2]+3,y+6);
  doc.text('Qty',(tCols[3]+tCols[4])/2,y+6,{align:'center'});
  doc.text('Rate',tCols[5]-3,y+6,{align:'right'});
  doc.text('Amount',tCols[6]-3,y+6,{align:'right'});
  y+=9;

  const periodStr=invoiceBillingPeriod(invoice);
  invoice.lines.forEach((item,index)=>{
    const calc=lineCalc(item);
    const periodLines=index===0?wrapped(periodStr,tCols[2]-tCols[1]-6):[];
    const descLines=wrapped(item.description||'Item / service',tCols[3]-tCols[2]-6);
    const taxNote=`GST @ ${Number(item.tax??0)}%${Number(item.discount||0)>0?` • Discount ${item.discount}%`:''}`;
    const rowH=Math.max(18,periodLines.length*4+6,descLines.length*4+11);
    doc.setDrawColor(...line);doc.rect(left,y,fullW,rowH);
    tCols.slice(1,-1).forEach(cx=>doc.line(cx,y,cx,y+rowH));

    doc.setTextColor(...ink);doc.setFont('helvetica','normal');doc.setFontSize(8);
    doc.text(String(index+1),(tCols[0]+tCols[1])/2,y+6,{align:'center'});
    if(periodLines.length)doc.text(periodLines,tCols[1]+3,y+6);
    doc.setFont('helvetica','bold');doc.text(descLines,tCols[2]+3,y+6);
    doc.setFont('helvetica','normal');doc.setFontSize(7.5);doc.setTextColor(...muted);
    doc.text(taxNote,tCols[2]+3,y+6+descLines.length*4+1.5);
    doc.setFontSize(8);doc.setTextColor(...ink);
    doc.text(String(item.qty||1),(tCols[3]+tCols[4])/2,y+6,{align:'center'});
    doc.text(inr(item.rate),tCols[5]-3,y+6,{align:'right'});
    doc.text(inr(calc.base),tCols[6]-3,y+6,{align:'right'});
    y+=rowH;
  });
  y+=6;

  // Payment & Bank Settlement Details (Left) + Totals (Right)
  const splitX=left+100,rightW=right-splitX;
  const custState=String(customer?.gstin||'').trim().slice(0,2);
  const bizState=String(biz.gstin||'').trim().slice(0,2);
  const isInterState=custState&&bizState&&custState!==bizState;
  const taxRates=[...new Set(invoice.lines.map(l=>Number(l.tax??0)))];
  const taxPrefix=isInterState?'IGST':'GST';
  const taxLabel=taxRates.length===1?`${taxPrefix} (${taxRates[0]}%)`:taxPrefix;

  const wordsLines=wrapped(numberWords(invoice.totals.total),rightW-6);
  const totalsRows=[
    ['Taxable Subtotal',inr(invoice.totals.subtotal),false],
    ['Discount',inr(invoice.totals.discount),false],
    [taxLabel,inr(invoice.totals.tax),false],
    ['Total Amount Due',inr(invoice.totals.total),true]
  ];
  const totalsTableH=totalsRows.length*8;
  const wordsBlockH=7+wordsLines.length*4+3;
  const summaryH=Math.max(46,totalsTableH+wordsBlockH);

  doc.setDrawColor(...line);
  doc.rect(left,y,fullW,summaryH);
  doc.line(splitX,y,splitX,y+summaryH);

  // Left: Bank Details
  doc.setFont('helvetica','bold');doc.setFontSize(8);doc.setTextColor(...navy);
  doc.text('PAYMENT & BANK SETTLEMENT DETAILS',left+3,y+6);
  const bankItems=[
    ['Account Holder:',biz.owner?`${biz.owner} / ${biz.name}`:biz.name],
    ['Bank Name:',biz.bank||'-'],
    ['Branch:',biz.branch||'-'],
    ['Account No.:',biz.account||'-'],
    ['IFSC Code:',biz.ifsc||'-']
  ];
  let by=y+13;
  doc.setFontSize(8);
  bankItems.forEach(([lbl,val])=>{
    doc.setFont('helvetica','bold');doc.setTextColor(...ink);doc.text(lbl,left+3,by);
    const lw=doc.getTextWidth(lbl+' ');
    doc.setFont('helvetica','normal');doc.text(String(val),left+3+lw,by);
    by+=5.5;
  });

  // Right: Totals + In Words
  let ty=y;
  totalsRows.forEach(([lbl,val,isGrand])=>{
    if(isGrand){
      doc.setFillColor(...soft);doc.rect(splitX,ty,rightW,8,'F');
      doc.setDrawColor(...ink);doc.line(splitX,ty,right,ty);doc.line(splitX,ty+8,right,ty+8);
      doc.setFont('helvetica','bold');doc.setFontSize(8.5);doc.setTextColor(...navy);
    }else{
      doc.setDrawColor(...line);doc.line(splitX,ty+8,right,ty+8);
      doc.setFont('helvetica','bold');doc.setFontSize(8);doc.setTextColor(...ink);
    }
    doc.text(lbl,splitX+3,ty+5.4);
    doc.text(val,right-3,ty+5.4,{align:'right'});
    ty+=8;
  });
  doc.setFont('helvetica','bold');doc.setFontSize(7.5);doc.setTextColor(...ink);
  doc.text('Total Amount (In Words):',splitX+3,ty+5.5);
  doc.setFont('helvetica','normal');doc.setTextColor(...muted);
  doc.text(wordsLines,splitX+3,ty+10);

  y+=summaryH+10;

  // Declaration & Signature
  doc.setFont('helvetica','bold');doc.setFontSize(8);doc.setTextColor(...ink);
  doc.text(`For ${biz.name.toUpperCase()}`,right,y,{align:'right'});

  const declText=invoice.notes?.trim()
    ?`${invoice.notes.trim()}`
    :'Certified that the particulars given above are true and correct, and the amount indicated represents the price actually charged for the services rendered.';
  const declLines=wrapped(`Declaration: ${declText}`,98);
  doc.setFont('helvetica','normal');doc.setFontSize(7.8);doc.setTextColor(...muted);
  doc.text(declLines,left,y+8);

  const sigY=y+18;
  doc.setDrawColor(...ink);doc.setLineWidth(0.4);doc.line(right-60,sigY,right,sigY);
  doc.setFont('helvetica','bold');doc.setFontSize(8);doc.setTextColor(...ink);
  doc.text(`Authorized Signatory (${biz.owner||biz.name})`,right,sigY+5,{align:'right'});

  // Footer
  doc.setDrawColor(...line);doc.setLineWidth(0.3);doc.line(left,285,right,285);
  doc.setFont('helvetica','normal');doc.setFontSize(7.5);doc.setTextColor(...muted);
  doc.text(`${biz.name} — Tax Invoice ${invoice.number} | Thank you for your business.`,left,290);
  doc.text('Page 1 of 1',right,290,{align:'right'});

  doc.save(`Tax_Invoice_${String(invoice.number||'invoice').replaceAll('/','-')}.pdf`);
  toast('Invoice PDF downloaded');
}

$('#downloadDraft').onclick=()=>{
  if(!validateBillingDates())return;
  const invoice=currentDraftInvoice(),customer=state.customers.find(x=>x.id===$('#invoiceCustomer').value);
  downloadInvoicePdf(invoice,customer);
};

function addSavedDownloadButtons(){
  $$('[data-print]').forEach(printButton=>{
    if(printButton.parentElement.querySelector(`[data-download="${printButton.dataset.print}"]`))return;
    const button=document.createElement('button');
    button.className='mini-btn';
    button.dataset.download=printButton.dataset.print;
    button.textContent='Download PDF';
    button.onclick=()=>{
      const invoice=state.invoices.find(x=>x.id===button.dataset.download),customer=state.customers.find(x=>x.id===invoice.customerId);
      downloadInvoicePdf(invoice,customer);
    };
    printButton.before(button);
  });
}
new MutationObserver(addSavedDownloadButtons).observe($('#invoiceList'),{childList:true,subtree:true});

function renderCompanyProfile(){
  const comp=window.billingBackend?.company||{};
  $('#profileName').value=comp.name||'';
  $('#profileLegalName').value=comp.legal_name||'';
  $('#profileGstin').value=comp.gstin||'';
  $('#profileInvoicePrefix').value=comp.invoice_prefix||'INV';
  $('#profilePhone').value=comp.phone||'';
  $('#profileEmail').value=comp.email||'';
  $('#profileAddress').value=comp.address||'';
  $('#profileBankName').value=comp.bank_name||'';
  $('#profileBankBranch').value=comp.bank_branch||'';
  $('#profileBankAccount').value=comp.bank_account||'';
  $('#profileBankIfsc').value=comp.bank_ifsc||'';

  currentLogoData=safeLogoSrc(comp.logo_data);
  $('#companyLogoPreview').src=currentLogoData||'assets/skone-logo.webp';
  $('#companyRole').textContent=(window.billingBackend?.role||'OWNER').toUpperCase();
  $('#profileMessage').textContent='';
  $('#profileMessage').className='profile-message';
}

function initCompanyEvents(){
  const logoInput=$('#companyLogo');
  if(logoInput){
    logoInput.onchange=e=>{
      const file=e.target.files?.[0];
      if(!file)return;
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)){
        toast('Please select a PNG, JPG, or WebP image.');
        logoInput.value='';
        return;
      }
      if(file.size>500*1024){
        toast('Logo must be 500 KB or smaller.');
        logoInput.value='';
        return;
      }
      const reader=new FileReader();
      reader.onload=evt=>{
        const img=new Image();
        img.onerror=()=>{toast('Could not read the selected image.');logoInput.value='';};
        img.onload=()=>{
          const maxW=500,maxH=250;
          let w=img.width,h=img.height;
          if(w>maxW||h>maxH){
            const ratio=Math.min(maxW/w,maxH/h);
            w=Math.round(w*ratio);
            h=Math.round(h*ratio);
          }
          const canvas=document.createElement('canvas');
          canvas.width=w;
          canvas.height=h;
          const ctx=canvas.getContext('2d');
          ctx.drawImage(img,0,0,w,h);
          currentLogoData=canvas.toDataURL('image/png',0.9);
          $('#companyLogoPreview').src=currentLogoData;
          toast('Logo selected! Click "Save company profile" to apply.');
        };
        img.src=evt.target.result;
      };
      reader.readAsDataURL(file);
    };
  }

  const removeLogoBtn=$('#removeCompanyLogo');
  if(removeLogoBtn){
    removeLogoBtn.onclick=()=>{
      currentLogoData='';
      if(logoInput)logoInput.value='';
      $('#companyLogoPreview').src='assets/skone-logo.webp';
      toast('Default logo chosen. Click "Save company profile" to apply.');
    };
  }

  const profileForm=$('#companyProfileForm');
  if(profileForm){
    profileForm.onsubmit=async e=>{
      e.preventDefault();
      const msg=$('#profileMessage');
      const btn=$('#saveCompanyProfile');
      btn.disabled=true;
      msg.textContent='Saving profile...';
      msg.className='profile-message';
      try{
        const payload={
          name:$('#profileName').value.trim(),
          legal_name:$('#profileLegalName').value.trim(),
          gstin:$('#profileGstin').value.trim().toUpperCase(),
          invoice_prefix:$('#profileInvoicePrefix').value.trim().toUpperCase()||'INV',
          phone:$('#profilePhone').value.trim(),
          email:$('#profileEmail').value.trim(),
          address:$('#profileAddress').value.trim(),
          bank_name:$('#profileBankName').value.trim(),
          bank_branch:$('#profileBankBranch').value.trim(),
          bank_account:$('#profileBankAccount').value.trim(),
          bank_ifsc:$('#profileBankIfsc').value.trim().toUpperCase(),
          logo_data:currentLogoData||null
        };
        await window.billingBackend.updateCompany(payload);
        msg.textContent='Company profile saved successfully!';
        msg.className='profile-message success';
        toast('Company profile saved successfully!');
        updateBrandDisplay();
      }catch(err){
        msg.textContent=err.message||'Failed to save company profile.';
        msg.className='profile-message error';
        toast(err.message||'Error saving profile');
      }finally{
        btn.disabled=false;
      }
    };
  }

  const compNameLink=$('#companyName');
  if(compNameLink){
    compNameLink.onclick=()=>showView('company');
  }
}

async function boot(){
  try{
    initCompanyEvents();
    await window.billingBackend.ready;
    const context=await window.billingBackend.waitForCompany();
    storageKey=`${KEY}:${context.company.id}`;
    draft={lines:[]};

    const cloudState=await window.billingBackend.loadState();
    const cachedState=JSON.parse(localStorage.getItem(storageKey)||'null');

    if(cloudState&&Array.isArray(cloudState.customers)){
      state=cloudState;
    }else if(cachedState&&Array.isArray(cachedState.customers)){
      state=cachedState;
    }else{
      // Clean isolated state for each new company
      const isDefaultSkone=(context.company.name||'').toLowerCase().includes('sk one');
      state={
        customers:[{id:crypto.randomUUID(),name:'Walk-in Customer',phone:'',gstin:'',address:''}],
        items: isDefaultSkone ? [
          {id:crypto.randomUUID(),name:'Computer / Laptop Repair',rate:750,tax:18},
          {id:crypto.randomUUID(),name:'Remote Technical Support',rate:500,tax:18},
          {id:crypto.randomUUID(),name:'Windows Installation',rate:800,tax:18}
        ] : [],
        invoices:[]
      };
      save();
    }

    if(!Array.isArray(state.customers)) state.customers=[];
    if(!state.customers.length){
      state.customers.push({id:crypto.randomUUID(),name:'Walk-in Customer',phone:'',gstin:'',address:''});
    }
    if(!Array.isArray(state.items)) state.items=[];
    if(!Array.isArray(state.invoices)) state.invoices=[];

    updateBrandDisplay();
    $('#signOutBtn').onclick=()=>window.billingBackend.signOut();
    renderDashboard();renderCustomers();renderItems();addSavedDownloadButtons();
  }catch(error){
    console.error(error);
    const message=document.getElementById('authMessage');
    if(message){message.textContent=error.message||'Could not load the company workspace.';message.className='auth-message error'}
  }
}
boot();
