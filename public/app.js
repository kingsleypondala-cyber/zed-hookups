const $ = (s) => document.querySelector(s);
let authMode = 'register', currentUser = null, selectedMember = null, members = [];
$('#year').textContent = new Date().getFullYear();
const toast = (message) => { const el=$('#toast'); el.textContent=message; el.classList.add('show'); setTimeout(()=>el.classList.remove('show'),3000); };
async function api(url, options={}) {
  const opts={credentials:'same-origin',...options,headers:{...(options.headers||{})}};
  if (opts.body && !(opts.body instanceof FormData)) { opts.headers['Content-Type']='application/json'; opts.body=JSON.stringify(opts.body); }
  const response=await fetch(url,opts); const data=await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong.'); return data;
}
function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function calculateAge(date){const b=new Date(`${date}T00:00:00`),n=new Date();let a=n.getFullYear()-b.getFullYear();if(n.getMonth()<b.getMonth()||(n.getMonth()===b.getMonth()&&n.getDate()<b.getDate()))a--;return a;}
function openAuth(mode='register'){setAuthMode(mode);$('#authModal').hidden=false;}
function closeAuth(){$('#authModal').hidden=true;$('#formError').textContent='';}
function setAuthMode(mode){
  authMode=mode;const reg=mode==='register';$('#registerFields').hidden=!reg;$('#tabRegister').classList.toggle('active',reg);$('#tabLogin').classList.toggle('active',!reg);
  $('#modalTitle').textContent=reg?'Create your profile':'Welcome back';$('#modalSub').textContent=reg?'Meet people and start meaningful conversations.':'Log in to continue your conversations.';$('#submitAuth').textContent=reg?'Create account':'Log in';
  $('#registerFields').querySelectorAll('input,select,textarea').forEach(x=>x.required=reg&&['displayName','birthDate','country'].includes(x.name));
  const pw=$('input[name="password"]');pw.autocomplete=reg?'new-password':'current-password';pw.minLength=reg?12:1;
}
$('#signupOpen').onclick=()=>openAuth('register');$('#heroJoin').onclick=()=>openAuth('register');$('#loginOpen').onclick=()=>openAuth('login');$('#modalClose').onclick=closeAuth;
$('#tabRegister').onclick=()=>setAuthMode('register');$('#tabLogin').onclick=()=>setAuthMode('login');$('#authModal').addEventListener('click',e=>{if(e.target===$('#authModal'))closeAuth();});
// Browser-side date limit is a convenience; the server independently verifies adult age.
const dobInput=$('input[name="birthDate"]');const cutoff=new Date();cutoff.setFullYear(cutoff.getFullYear()-18);dobInput.max=cutoff.toISOString().slice(0,10);
$('#authForm').addEventListener('submit',async e=>{
  e.preventDefault();const form=new FormData(e.currentTarget),body=Object.fromEntries(form.entries());$('#formError').textContent='';
  try{const result=await api(authMode==='register'?'/api/register':'/api/login',{method:'POST',body});currentUser=result.user;closeAuth();await showMemberApp();toast(authMode==='register'?'Welcome to ZED HOOKUPS!':'You are signed in.');}
  catch(err){$('#formError').textContent=err.message;}
});
async function showMemberApp(){
  $('#publicMain').hidden=true;$('.topbar').hidden=true;$('.site-footer').hidden=true;$('#authModal').hidden=true;$('#memberApp').hidden=false;
  $('#welcomeUser').textContent=currentUser.display_name;$('.admin-only').hidden=currentUser.role!=='admin';
  $('#profileName').value=currentUser.display_name||'';$('#profileCountry').value=currentUser.country||'';$('#profileInterested').value=currentUser.interested_in||'Everyone';$('#profileBio').value=currentUser.bio||'';
  switchView('discover');await loadProfiles();
}
async function restoreSession(){try{const result=await api('/api/me');currentUser=result.user;await showMemberApp();}catch(_){}}
function profileCard(p){
  const card=document.createElement('article');card.className='profile-card';
  const photo=p.photo_id?`<img src="/api/photos/${encodeURIComponent(p.photo_id)}/file" alt="Approved profile photo">`:`<div class="profile-photo">${escapeHtml((p.display_name||'?').slice(0,1).toUpperCase())}</div>`;
  const age=p.birth_date?calculateAge(p.birth_date):'';
  card.innerHTML=`${photo}<div class="profile-info"><h3>${escapeHtml(p.display_name)}${age?`, ${age}`:''}</h3><small>${escapeHtml(p.country||'')}</small><p>${escapeHtml(p.bio||'No introduction added yet.')}</p><div class="profile-actions"><button class="btn btn-primary message-member">Message</button><button class="btn btn-outline report-member">Report</button></div></div>`;
  card.querySelector('.message-member').onclick=()=>openConversation(p);card.querySelector('.report-member').onclick=()=>reportMember(p);return card;
}
async function loadProfiles(){
  try{const result=await api('/api/profiles');members=result.profiles;const grid=$('#membersGrid');grid.innerHTML='';
    if(!members.length){grid.innerHTML='<div class="form-panel"><b>No other profiles yet.</b><p class="muted">Invite friends who are 18 or older, or check back later.</p></div>';return;}
    members.forEach(p=>grid.append(profileCard(p)));
  }catch(e){toast(e.message);}
}
$('#refreshProfiles').onclick=loadProfiles;
function switchView(view){document.querySelectorAll('.app-view').forEach(el=>el.hidden=el.id!==`view-${view}`);document.querySelectorAll('.side-link').forEach(el=>el.classList.toggle('selected',el.dataset.view===view));if(view==='admin'&&currentUser?.role==='admin')loadAdmin();}
document.querySelectorAll('.side-link').forEach(b=>b.onclick=()=>switchView(b.dataset.view));
$('#profileForm').onsubmit=async e=>{e.preventDefault();const body={displayName:$('#profileName').value,country:$('#profileCountry').value,interestedIn:$('#profileInterested').value,bio:$('#profileBio').value};try{const r=await api('/api/profile',{method:'PATCH',body});currentUser={...currentUser,...r.user};$('#welcomeUser').textContent=currentUser.display_name;$('#profileStatus').textContent='Profile updated.';toast('Your profile has been saved.');await loadProfiles();}catch(err){$('#profileStatus').textContent=err.message;}};
$('#photoForm').onsubmit=async e=>{e.preventDefault();const form=new FormData(e.currentTarget);try{const r=await api('/api/photos',{method:'POST',body:form});$('#photoStatus').textContent=r.message;e.currentTarget.reset();}catch(err){$('#photoStatus').textContent=err.message;}};
function openConversation(p){selectedMember=p;switchView('messages');$('#chatTitle').textContent=`Chat with ${p.display_name}`;loadMessages();}
async function loadMessages(){if(!selectedMember)return;try{const result=await api(`/api/messages/${selectedMember.id}`);const box=$('#chatMessages');box.innerHTML='';if(!result.messages.length)box.innerHTML='<p class="muted">Say hello and start the conversation.</p>';result.messages.forEach(m=>{const div=document.createElement('div');div.className='bubble'+(Number(m.sender_id)===Number(currentUser.id)?' mine':'');div.textContent=m.body;box.append(div);});box.scrollTop=box.scrollHeight;}catch(e){toast(e.message);}}
$('#messageForm').onsubmit=async e=>{e.preventDefault();if(!selectedMember)return;const input=$('#messageInput');try{await api('/api/messages',{method:'POST',body:{recipientId:selectedMember.id,body:input.value}});input.value='';await loadMessages();}catch(err){toast(err.message);}};
async function reportMember(p){const reason=prompt(`Why are you reporting ${p.display_name}? Please provide at least 5 characters.`);if(!reason)return;try{await api('/api/reports',{method:'POST',body:{reportedUserId:p.id,reason}});toast('Thank you. Your report has been submitted.');}catch(e){toast(e.message);}}
async function loadAdmin(){
  try{
    const [stats,photos,reports,users]=await Promise.all([api('/api/admin/overview'),api('/api/admin/photos'),api('/api/admin/reports'),api('/api/admin/users')]);
    $('#adminStats').innerHTML=Object.entries({Members:stats.members,Suspended:stats.suspended,'Open reports':stats.openReports,'Photos pending':stats.pendingPhotos}).map(([k,v])=>`<div class="stat-card"><b>${v}</b><small>${k}</small></div>`).join('');
    $('#adminUsers').innerHTML=users.users.length?users.users.map(u=>`<div class="admin-row"><span><b>${escapeHtml(u.display_name)}</b><small>${escapeHtml(u.email)} · ${escapeHtml(u.country)} · ${u.status}</small></span><button class="btn btn-outline" data-user="${u.id}" data-status="${u.status==='active'?'suspended':'active'}">${u.status==='active'?'Suspend':'Restore'}</button></div>`).join(''):'<p class="muted">No member accounts yet.</p>';
    $('#pendingPhotos').innerHTML=photos.photos.length?photos.photos.map(p=>`<div class="admin-row"><span>${escapeHtml(p.display_name)} · Photo #${p.id}</span><span><button class="btn btn-primary" data-photo="${p.id}" data-status="approved">Approve</button> <button class="btn btn-outline" data-photo="${p.id}" data-status="rejected">Reject</button></span></div>`).join(''):'<p class="muted">No photos waiting for review.</p>';
    $('#reportsList').innerHTML=reports.reports.length?reports.reports.map(r=>`<div class="admin-row"><span><b>${escapeHtml(r.reported_name)}</b><small>Reported by ${escapeHtml(r.reporter_name)} · ${escapeHtml(r.reason)} · ${r.status}</small></span><span><button class="btn btn-outline" data-report="${r.id}" data-status="reviewed">Reviewed</button><button class="btn btn-outline" data-report="${r.id}" data-status="dismissed">Dismiss</button></span></div>`).join(''):'<p class="muted">No reports.</p>';
    $('#adminUsers').querySelectorAll('[data-user]').forEach(b=>b.onclick=async()=>{try{await api(`/api/admin/users/${b.dataset.user}`,{method:'PATCH',body:{status:b.dataset.status}});loadAdmin();}catch(e){toast(e.message);}});
    $('#pendingPhotos').querySelectorAll('[data-photo]').forEach(b=>b.onclick=async()=>{try{await api(`/api/admin/photos/${b.dataset.photo}`,{method:'PATCH',body:{status:b.dataset.status}});loadAdmin();}catch(e){toast(e.message);}});
    $('#reportsList').querySelectorAll('[data-report]').forEach(b=>b.onclick=async()=>{try{await api(`/api/admin/reports/${b.dataset.report}`,{method:'PATCH',body:{status:b.dataset.status}});loadAdmin();}catch(e){toast(e.message);}});
  }catch(e){toast(e.message);}
}
$('#refreshAdmin').onclick=loadAdmin;
$('#logoutBtn').onclick=async()=>{try{await api('/api/logout',{method:'POST'});}catch(_){}location.reload();};
restoreSession();
