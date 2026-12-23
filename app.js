const $=id=>document.getElementById(id);let currentUrl;
const departments=new Map([
 ['Vídeo','#C8C5BB'], ['Áudio','#F44324'],
 ['Iluminação','#F2DC18'], ['Estruturas','#308F00'],
 ['Textil','#C95C9D'], ['Power','#284CB8'],
 ['IT','#773AC2'], ['FX','#F19F10']
]);
const fontBytes=base64=>Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
for(const [style,weight] of [['regular','400'],['bold','700']]){
 const face=new FontFace('Open Sans',fontBytes(LABEL_FONTS[style]),{weight});
 document.fonts.add(face);
}
function rgbComponents(hex){
 return hex.slice(1).match(/../g).map(c=>parseInt(c,16)/255);
}
// Choose the more legible of black and white using relative luminance.
function ink(hex){
 const [r,g,b]=rgbComponents(hex||'#ffffff').map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
 return .2126*r+.7152*g+.0722*b>.179?'#000000':'#ffffff';
}
const choices=$('departmentChoices');
for(const [name,hex] of departments){
 const label=document.createElement('label');
 const radio=document.createElement('input');
 radio.type='radio';
 radio.name='department';
 radio.value=name;
 label.style.backgroundColor=hex;
 label.style.color=ink(hex);
 label.append(radio,name);
 choices.append(label);
}
const chosenDepartment=()=>choices.querySelector('input:checked');
function updateDepartment(){
 $('clearDepartment').hidden=!chosenDepartment();
}
choices.addEventListener('change',updateDepartment);
$('clearDepartment').addEventListener('click',()=>{
 const selected=chosenDepartment();
 if(!selected)return;
 selected.checked=false;
 selected.focus();
 updateDepartment();
 markChanged();
});
window.addEventListener('pageshow',updateDepartment);

function fitText(font,text,w,h,max,min=7){
 for(let size=max;size>=min;size=Math.round((size-.25)*100)/100){
  const lines=[];let tooWide=false;
  for(const paragraph of text.split('\n')){let line='';for(const word of paragraph.split(/\s+/)){
   if(font.widthOfTextAtSize(word,size)>w){tooWide=true;break;}
   const next=line?line+' '+word:word;if(font.widthOfTextAtSize(next,size)>w){lines.push(line);line=word;}else line=next;
  }lines.push(line);if(tooWide)break;}
  if(!tooWide&&lines.length*size*1.22<=h)return {lines,size};
 }throw Error('O texto excede o espaço disponível no PDF. Reduz o conteúdo ou abrevia as descrições.');
}
// Preserve the user's explicit column assignment. Never move items automatically.
function fitContent(font,columns,w,h){
 const gap=14,width=(w-gap*(columns.length-1))/columns.length;
 for(let size=12;size>=6;size-=.25){
  const output=[];let fits=true;
  for(let column=0;column<columns.length;column++){
   const text=columns[column].trim();if(!text)continue;
   const x=column*(width+gap),lineHeight=size*1.22;
   let row=0;
   for(const item of text.split('\n')){
    // Reserve the actual width of "quantity × " on every continuation line.
    const prefix=item.match(/^\d+\s+×\s+/)?.[0]||'';
    const indent=font.widthOfTextAtSize(prefix,size);
    const description=item.slice(prefix.length).trim();
    if(!description)continue;
    let lines;
    try{lines=fitText(font,description,width-indent,h,size,size).lines;}
    catch{fits=false;break;}
    if((row+lines.length)*lineHeight>h){fits=false;break;}
    lines.forEach((line,i)=>output.push({
     text:i===0?prefix+line:line,
     x:i===0?x:x+indent,
     offset:row++*lineHeight
    }));
   }
   if(!fits)break;
  }
  if(fits)return {size,lines:output,columns:columns.length};
 }
 throw Error(columns.length===1?'O conteúdo excede o espaço de uma coluna. Ativa «Usar duas colunas» e coloca alguns elementos à direita, ou abrevia as descrições.':'Uma das colunas está cheia. Redistribui os elementos entre as colunas ou abrevia as descrições.');
}
// Paint behind the existing Department heading, preserving the original type and baseline.
// The template is a single PDF stream with a white background and a separate heading.
function colorBand(source,hex){
 const heading='BT\n10 0 0 10 19.7275 265.1797 Tm\n[(Depar)-13.9 (tment:)]TJ\nET';
 if(!source.includes(heading))throw Error('O modelo da etiqueta não permite aplicar a cor. Limpa a seleção do departamento.');
 const fill=rgbComponents(hex).map(c=>c.toFixed(5)).join(' ');
 const instructions=[
  'q',fill+' rg','19.6166 253.92 m 462.2736 253.92 l 462.2736 282.18 l 19.6166 282.47 l h f',
  rgbComponents(ink(hex)).join(' ')+' rg','1 0 0 1 5 0 cm',heading,'Q'
 ].join('\n');
 return source.replace(heading,instructions);
}

function expandContent(source){
 // Equipment was positioned relative to Content. Give it its original absolute
 // coordinates so moving Content does not shift any of the other headings.
 const heading='10 0 0 10 133.7603 173.2217 Tm\n[(Cont)2 (ent:)]TJ\n-11.414 6.441 Td';
 const divider='q\n1 0 0 1 126.7482 184.252 cm\n0 0 m\n0 -72.808 l\nS\nQ\n';
 if(!source.includes(heading)||!source.includes(divider)){
  throw Error('Não foi possível ajustar o espaço da fotografia neste modelo.');
 }
 return source.replace(divider,'').replace(heading,
  '10 0 0 10 19.6203 173.2217 Tm\n[(Cont)2 (ent:)]TJ\n10 0 0 10 19.6203 237.6317 Tm');
}

function prepareTemplate(doc,page,band,hasPhoto){
 if(!band&&hasPhoto)return;
 const {PDFName,decodePDFRawStream}=PDFLib;
 const bytes=decodePDFRawStream(page.node.Contents()).decode();
 let source=Array.from(bytes,c=>String.fromCharCode(c)).join('');
 if(!hasPhoto)source=expandContent(source);
 if(band)source=colorBand(source,band);
 const stream=doc.context.flateStream(Uint8Array.from(source,c=>c.charCodeAt(0)));
 page.node.set(PDFName.of('Contents'),doc.context.register(stream));
}

async function buildPdf(values,photo){
 const {PDFDocument,PDFName,rgb}=PDFLib;
 const doc=await PDFDocument.load(fontBytes(TEMPLATE));
 for(const p of doc.getPages())p.node.delete(PDFName.of('Annots'));
 doc.catalog.delete(PDFName.of('AcroForm'));
 const page=doc.getPages()[0],band=departments.get(values.department);
 prepareTemplate(doc,page,band,Boolean(photo));
 page.pushOperators(PDFLib.setCharacterSpacing(0),PDFLib.setWordSpacing(0));
 doc.registerFontkit(fontkit);
 const regular=await doc.embedFont(fontBytes(LABEL_FONTS.regular));
 const bold=await doc.embedFont(fontBytes(LABEL_FONTS.bold));
 const boxes={
  department:band?[95,258,362,15,12]:[89,258,372,15,12],
  equipment:[21,194,438,38,17], content:photo?[134,112,325,57,12]:[21,112,438,57,12], date:[379,47,79,40,14]
 };
 const dark=rgb(.08,.08,.08);
 for(const [key,[x,y,w,h,max]] of Object.entries(boxes)){
  const text=key==='department'?(band?values.department.toUpperCase():''):(values[key]||'').trim();
  const font=key==='equipment'?bold:regular;
  if(key==='content'){
   const layout=fitContent(font,values.contentColumns||[text],w,h);
   for(const line of layout.lines){
    page.drawText(line.text,{x:x+line.x,y:y+h-layout.size-line.offset,size:layout.size,font,color:dark});
   }
   continue;
  }
  if(!text)continue;
  const fit=fitText(font,text,w,h,max);
  const color=key==='department'&&band?rgb(...rgbComponents(ink(band))):dark;
  const baseline=key==='department'?265.18:y+h-fit.size;
  fit.lines.forEach((line,i)=>page.drawText(line,{x,y:baseline-i*fit.size*1.22,size:fit.size,font,color}));
 }
 if(photo){const im=photo.type==='image/png'?await doc.embedPng(photo.bytes):await doc.embedJpg(photo.bytes);const s=Math.min(97/im.width,73/im.height);page.drawImage(im,{x:22+(97-im.width*s)/2,y:112+(73-im.height*s)/2,width:im.width*s,height:im.height*s});}return doc.save();}
function showModel(hasPhoto){
 const model=$('model');
 model.src=hasPhoto?'modelo.png?v=14':'modelo-sem-foto.png?v=17';
 model.alt=hasPhoto?'Etiqueta com espaço para fotografia':'Etiqueta com conteúdo a toda a largura';
 $('removePhoto').hidden=!hasPhoto;
 $('preview').hidden=true;
 $('preview').removeAttribute('src');
 model.hidden=false;
 $('download').hidden=true;
 if(currentUrl){URL.revokeObjectURL(currentUrl);currentUrl=null;}
 $('previewNote').textContent='Clica em «Gerar PDF» para ver a etiqueta preenchida.';
}
$('photo').addEventListener('change',()=>{
 showModel(Boolean($('photo').files.length));
 markChanged();
});
$('removePhoto').addEventListener('click',()=>{
 $('photo').value='';
 showModel(false);
 markChanged();
 $('photo').focus();
});
$('form').addEventListener('submit',async e=>{e.preventDefault();$('generate').disabled=true;$('download').hidden=true;$('status').textContent='A preparar o PDF…';try{const values={department:chosenDepartment()?.value||'',equipment:$('equipment').value,contentColumns:$('twoColumns').checked?[readItems('items'),readItems('itemsRight')]:[readItems('items')],date:$('date').value.split('-').reverse().join('/')};const f=$('photo').files[0];if(f&&(!['image/png','image/jpeg'].includes(f.type)||f.size>10*1024*1024))throw Error('Seleciona uma imagem JPG ou PNG até 10 MB.');const bytes=await buildPdf(values,f?{type:f.type,bytes:await f.arrayBuffer()}:null);if(currentUrl)URL.revokeObjectURL(currentUrl);currentUrl=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));$('preview').src=currentUrl;$('preview').hidden=false;$('model').hidden=true;$('download').href=currentUrl;$('download').download='Etiqueta-'+(values.equipment.slice(0,50).replace(/[^a-zA-Z0-9À-ÿ_-]/g,'-')||'case')+'.pdf';$('download').hidden=false;$('previewNote').textContent='Resultado da última geração. Se alterares os dados, gera novamente.';$('status').textContent='PDF pronto. Confirma o resultado e descarrega.';}catch(err){$('status').textContent='Não foi possível gerar: '+err.message;}finally{$('generate').disabled=false;}});
$('form').addEventListener('input',markChanged);
$('form').addEventListener('reset',()=>{$('clearDepartment').hidden=true;$('items').replaceChildren();$('itemsRight').replaceChildren();$('twoColumns').checked=false;$('rightColumn').hidden=true;$('leftTitle').textContent='Elementos';addItem();showModel(false);$('status').textContent='';});

function markChanged(){ $('download').hidden=true;$('status').textContent='Dados alterados. Clica em «Gerar PDF» para atualizar.'; }
function addItem(focus=false,target='items'){
 const row=document.createElement('div');row.className='item-row';
 row.innerHTML='<label>Quantidade<input class="quantity" type="number" min="1" max="9999" step="1" value="1" required aria-label="Quantidade"></label><label>Descrição<input class="description" type="text" maxlength="150" placeholder="Ex.: Cabo HDMI" aria-label="Descrição do elemento"></label><button type="button" class="remove-item" aria-label="Remover elemento" title="Remover elemento">×</button>';
 row.querySelector('.remove-item').addEventListener('click',()=>{row.remove();if(!$(target).children.length)addItem(false,target);markChanged();});
 $(target).append(row);if(focus)row.querySelector('.description').focus();
}
function readItems(target='items'){return [...$(target).children].map(row=>{const description=row.querySelector('.description').value.trim();if(!description)return '';const quantity=Number(row.querySelector('.quantity').value);if(!Number.isInteger(quantity)||quantity<1||quantity>9999)throw Error('Usa quantidades inteiras entre 1 e 9999.');return quantity+' × '+description;}).filter(Boolean).join('\n');}
$('addRight').addEventListener('click',()=>{addItem(true,'itemsRight');markChanged();});
$('twoColumns').addEventListener('change',()=>{
 const enabled=$('twoColumns').checked;
 $('rightColumn').hidden=!enabled;$('leftTitle').textContent=enabled?'Coluna esquerda':'Elementos';
 if(enabled){$('leftTitle').textContent='Coluna esquerda';if(!$('itemsRight').children.length)addItem(false,'itemsRight');}
 else {
  // Preserve entered data when returning to one column.
  for(const row of [...$('itemsRight').children]){
   if(row.querySelector('.description').value.trim()){
    addItem(false,'items');const destination=$('items').lastElementChild;
    destination.querySelector('.quantity').value=row.querySelector('.quantity').value;
    destination.querySelector('.description').value=row.querySelector('.description').value;
   }
  }
  $('itemsRight').replaceChildren();
 }
 markChanged();
});
$('addItem').addEventListener('click',()=>{addItem(true);markChanged();});addItem();
