window.QingchangDialogs=(()=>{
 const stack=[];
 let sequence=0;
 let focusEpoch=0;
 const focusableSelector='button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),a[href],summary,[tabindex]:not([tabindex="-1"])';
 function focusable(panel){
  return [...panel.querySelectorAll(focusableSelector)].filter(node=>node.offsetParent!==null||node===document.activeElement);
 }
 function restoreFocus(node){
  if(!node||typeof node.focus!=='function'||!node.isConnected)return false;
  const epoch=++focusEpoch;
  const apply=()=>{
   if(epoch===focusEpoch&&node.isConnected)node.focus({preventScroll:true});
  };
  requestAnimationFrame(apply);
  setTimeout(apply,50);
  return true;
 }
 function settle(entry,value){
  if(entry.settled)return;
  entry.settled=true;
  const index=stack.indexOf(entry);
  if(index>=0)stack.splice(index,1);
  const finish=()=>{
   entry.back.remove();
   if(!stack.length)document.body.classList.remove('qc-dialog-open');
   restoreFocus(entry.opener);
   entry.resolve(value);
  };
  if(window.QingchangMotion?.animateExit)window.QingchangMotion.animateExit(entry.back,finish);
  else queueMicrotask(finish);
 }
 function buildContent(body,options){
  if(options.message){
   const message=document.createElement('p');
   message.className='qc-dialog-message';
   message.textContent=options.message;
   body.append(message);
  }
  if(options.detail){
   const detail=document.createElement('p');
   detail.className='qc-dialog-detail';
   detail.textContent=options.detail;
   body.append(detail);
  }
  if(options.content instanceof Node){
   const content=document.createElement('div');
   content.className='qc-dialog-content';
   content.append(options.content);
   body.append(content);
  }else if(options.content){
   const content=document.createElement('div');
   content.className='qc-dialog-content';
   content.insertAdjacentHTML('beforeend',String(options.content));
   body.append(content);
  }
  if(options.points?.length){
   const list=document.createElement('ul');
   list.className='qc-dialog-points';
   for(const point of options.points){
    if(!String(point||'').trim())continue;
    const item=document.createElement('li');
    item.textContent=String(point);
    list.append(item);
   }
   if(list.children.length)body.append(list);
  }
 }
 function show(options={}){
  const opener=options.trigger instanceof Element?options.trigger:document.activeElement;
  const id=`qc-dialog-${++sequence}`;
  return new Promise(resolve=>{
   const back=document.createElement('div');
   back.className='qc-dialog-back';
   back.dataset.qcDialogBack='';
   const panel=document.createElement('section');
   panel.className=`qc-dialog qc-dialog-${['sm','md','lg','xl'].includes(options.size)?options.size:'md'}${options.className?` ${options.className}`:''}`;
   panel.setAttribute('role',options.role==='alert'?'alertdialog':'dialog');
   panel.setAttribute('aria-modal','true');
   panel.setAttribute('aria-labelledby',`${id}-title`);
   if(options.message||options.detail)panel.setAttribute('aria-describedby',`${id}-body`);
   panel.tabIndex=-1;
   const head=document.createElement('header');
   head.className='qc-dialog-head';
   const heading=document.createElement('h2');
   heading.id=`${id}-title`;
   heading.textContent=options.title||'轻场';
   const close=document.createElement('button');
   close.type='button';
   close.className='qc-dialog-close';
   close.setAttribute('aria-label','关闭');
   close.title='关闭';
   close.textContent='×';
   head.append(heading,close);
   const body=document.createElement('div');
   body.className='qc-dialog-body';
   body.id=`${id}-body`;
   buildContent(body,options);
   const footer=document.createElement('footer');
   footer.className='qc-dialog-foot';
   const buttons=Array.isArray(options.buttons)&&options.buttons.length?options.buttons:[{
    label:'关闭',value:true,variant:'primary',autofocus:true
   }];
   panel.append(head,body,footer);
   back.append(panel);
   const entry={back,panel,opener,settled:false,resolve,cancelValue:options.cancelValue??null};
   back.addEventListener('pointerdown',event=>{
    if(event.target===back&&options.dismissible!==false)settle(entry,entry.cancelValue);
   });
   close.addEventListener('click',()=>settle(entry,entry.cancelValue));
   for(const definition of buttons){
    const button=document.createElement('button');
    button.type='button';
    button.className=`btn ${definition.variant==='danger'?'qc-danger':definition.variant==='primary'?'primary':definition.variant==='quiet'?'quiet':''}`.trim();
    button.textContent=definition.label||'确定';
    button.dataset.dialogValue=String(definition.value??definition.label??'');
    if(definition.disabled)button.disabled=true;
    if(definition.autofocus)button.dataset.autofocus='';
    button.addEventListener('click',()=>{
     if(entry.settled)return;
     panel.classList.add('is-busy');
     panel.querySelectorAll('button').forEach(node=>{node.disabled=true;});
     settle(entry,definition.value);
    });
    footer.append(button);
   }
   stack.push(entry);
   document.body.append(back);
   document.body.classList.add('qc-dialog-open');
   window.QingchangMotion?.enterSurface?.(back);
   setTimeout(()=>{
    if(entry.settled)return;
    focusEpoch++;
    const explicit=options.initialFocus instanceof Element?options.initialFocus:options.initialFocus?panel.querySelector(options.initialFocus):null;
    const automatic=panel.querySelector('[data-autofocus]');
    const dangerous=buttons.find(item=>item.variant==='danger');
    const cancel=dangerous?[...footer.querySelectorAll('button')].find(node=>node.dataset.dialogValue===String(entry.cancelValue)):null;
    const preferred=explicit||automatic||(dangerous?cancel:null)||focusable(panel)[0]||panel;
    preferred?.focus({preventScroll:true});
   },0);
  });
 }
 function confirm(options={}){
  const danger=options.danger===true;
  return show({
   ...options,
   size:options.size||'sm',
   role:'alert',
   cancelValue:false,
   buttons:[
    {label:options.cancelLabel||'取消',value:false,variant:'secondary'},
    {label:options.confirmLabel||'确定',value:true,variant:danger?'danger':'primary',autofocus:!danger}
   ]
  });
 }
 function alert(options={}){
  return show({
   ...options,
   size:options.size||'sm',
   role:'alert',
   buttons:[{label:options.confirmLabel||'知道了',value:true,variant:'primary',autofocus:true}]
  });
 }
 document.addEventListener('keydown',event=>{
  const entry=stack.at(-1);
  if(!entry)return;
  if(event.key==='Escape'){
   event.preventDefault();
   event.stopImmediatePropagation();
   settle(entry,entry.cancelValue);
   return;
  }
  if(event.key!=='Tab')return;
  const items=focusable(entry.panel);
  if(!items.length){event.preventDefault();entry.panel.focus();return;}
  const first=items[0],last=items.at(-1);
  if(event.shiftKey&&(document.activeElement===first||!entry.panel.contains(document.activeElement))){
   event.preventDefault();last.focus();
  }else if(!event.shiftKey&&(document.activeElement===last||!entry.panel.contains(document.activeElement))){
   event.preventDefault();first.focus();
  }
 },true);
 return {show,confirm,alert,focusable,restoreFocus,getDepth:()=>stack.length};
})();
