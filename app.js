const STORAGE_KEY = "agenda_consultas_v1";

const $ = (sel) => document.querySelector(sel);

const form = $("#formAgendamento");
const tbody = $("#tbody");
const emptyState = $("#emptyState");

const btnNovo = $("#btnNovo");
const btnCriarPrimeiro = $("#btnCriarPrimeiro");
const btnLimparTudo = $("#btnLimparTudo");
const btnCancelarEdicao = $("#btnCancelarEdicao");

const formTitle = $("#formTitle");
const modeBadge = $("#modeBadge");
const toast = $("#toast");

const busca = $("#busca");
const filtroStatus = $("#filtroStatus");
const ordenacao = $("#ordenacao");

const pills = {
  total: $("#pillTotal"),
  confirmadas: $("#pillConfirmadas"),
  agendadas: $("#pillAgendadas"),
  canceladas: $("#pillCanceladas"),
};

const fields = {
  id: null,
  nome: $("#nome"),
  cpf: $("#cpf"),
  telefone: $("#telefone"),
  email: $("#email"),
  especialidade: $("#especialidade"),
  medico: $("#medico"),
  data: $("#data"),
  inicio: $("#inicio"),
  fim: $("#fim"),
  tipo: $("#tipo"),
  observacoes: $("#observacoes"),
};

let state = {
  items: load(),
  editingId: null,
};

init();

function init(){
  // Máscaras simples
  fields.cpf.addEventListener("input", onCPFInput);
  fields.telefone.addEventListener("input", onPhoneInput);

  // Ações
  btnNovo.addEventListener("click", () => startCreate());
  btnCriarPrimeiro.addEventListener("click", () => startCreate());
  btnLimparTudo.addEventListener("click", () => clearAll());
  btnCancelarEdicao.addEventListener("click", () => cancelEdit());

  form.addEventListener("submit", onSubmit);

  busca.addEventListener("input", render);
  filtroStatus.addEventListener("change", render);
  ordenacao.addEventListener("change", render);

  // Data mínima (hoje)
  const todayISO = toISODate(new Date());
  fields.data.min = todayISO;

  startCreate(false);
  render();
}

function startCreate(focus = true){
  state.editingId = null;
  formTitle.textContent = "Novo agendamento";
  modeBadge.textContent = "Criando";
  modeBadge.style.background = "#eef2ff";
  modeBadge.style.color = "#3730a3";
  form.reset();
  clearErrors();
  fields.data.min = toISODate(new Date());
  if(focus) fields.nome.focus();
}

function startEdit(id){
  const item = state.items.find(x => x.id === id);
  if(!item) return;

  state.editingId = id;
  formTitle.textContent = "Editar agendamento";
  modeBadge.textContent = "Editando";
  modeBadge.style.background = "#fff7ed";
  modeBadge.style.color = "#9a3412";

  // Preencher
  fields.nome.value = item.nome;
  fields.cpf.value = item.cpf || "";
  fields.telefone.value = item.telefone;
  fields.email.value = item.email || "";
  fields.especialidade.value = item.especialidade;
  fields.medico.value = item.medico;
  fields.data.value = item.data;
  fields.inicio.value = item.inicio;
  fields.fim.value = item.fim;
  fields.tipo.value = item.tipo;
  fields.observacoes.value = item.observacoes || "";

  clearErrors();
  fields.nome.focus();
}

function cancelEdit(){
  startCreate();
  showToast("Edição cancelada.");
}

function onSubmit(ev){
  ev.preventDefault();
  clearErrors();

  const payload = readForm();
  const errors = validate(payload);

  if(errors.length){
    errors.forEach(({field, message}) => setError(field, message));
    showToast("Revise os campos destacados.");
    return;
  }

  // Conflito simples: mesmo médico, mesma data, horário sobreposto (ignora CANCELADA)
  const conflict = hasConflict(payload, state.editingId);
  if(conflict){
    showToast("Conflito: esse médico já possui consulta nesse horário.");
    setError("inicio", "Horário conflita com outra consulta.");
    setError("fim", "Horário conflita com outra consulta.");
    return;
  }

  if(state.editingId){
    state.items = state.items.map(x => x.id === state.editingId ? {
      ...x,
      ...payload,
    } : x);
    showToast("Agendamento atualizado!");
  }else{
    state.items.unshift({
      id: crypto.randomUUID(),
      status: "AGENDADA",
      createdAt: new Date().toISOString(),
      ...payload,
    });
    showToast("Agendamento criado!");
  }

  persist();
  startCreate(false);
  render();
}

function readForm(){
  return {
    nome: fields.nome.value.trim(),
    cpf: fields.cpf.value.trim(),
    telefone: fields.telefone.value.trim(),
    email: fields.email.value.trim(),
    especialidade: fields.especialidade.value,
    medico: fields.medico.value.trim(),
    data: fields.data.value,
    inicio: fields.inicio.value,
    fim: fields.fim.value,
    tipo: fields.tipo.value,
    observacoes: fields.observacoes.value.trim(),
  };
}

function validate(p){
  const errors = [];
  const required = ["nome","telefone","especialidade","medico","data","inicio","fim","tipo"];
  required.forEach(f => {
    if(!p[f]) errors.push({field:f, message:"Campo obrigatório."});
  });

  // Telefone básico
  if(p.telefone && p.telefone.replace(/\D/g,"").length < 10){
    errors.push({field:"telefone", message:"Telefone inválido."});
  }

  // Data/hora no futuro
  if(p.data && p.inicio){
    const start = toDateTime(p.data, p.inicio);
    if(start.getTime() < Date.now()){
      errors.push({field:"data", message:"A consulta deve ser no futuro."});
      errors.push({field:"inicio", message:"Horário deve ser no futuro."});
    }
  }

  // fim > inicio
  if(p.inicio && p.fim){
    const a = timeToMinutes(p.inicio);
    const b = timeToMinutes(p.fim);
    if(b <= a){
      errors.push({field:"fim", message:"Fim deve ser maior que início."});
    }
  }

  // Email (se preenchido)
  if(p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)){
    errors.push({field:"email", message:"E-mail inválido."});
  }

  return errors;
}

function hasConflict(p, editingId){
  const newStart = timeToMinutes(p.inicio);
  const newEnd = timeToMinutes(p.fim);

  return state.items.some(item => {
    if(item.id === editingId) return false;
    if(item.status === "CANCELADA") return false;

    const sameDoctor = normalize(item.medico) === normalize(p.medico);
    const sameDate = item.data === p.data;

    if(!sameDoctor || !sameDate) return false;

    const s = timeToMinutes(item.inicio);
    const e = timeToMinutes(item.fim);

    // sobreposição
    return newStart < e && newEnd > s;
  });
}

function render(){
  const q = normalize(busca.value || "");
  const st = filtroStatus.value;

  let items = [...state.items];

  // filtro
  if(st !== "TODOS"){
    items = items.filter(x => x.status === st);
  }

  // busca
  if(q){
    items = items.filter(x => {
      const hay = normalize(
        `${x.nome} ${x.medico} ${x.especialidade} ${x.tipo} ${x.status}`
      );
      return hay.includes(q);
    });
  }

  // ordenar
  items.sort(getSortFn(ordenacao.value));

  // stats
  const total = state.items.length;
  const confirmadas = state.items.filter(x => x.status === "CONFIRMADA").length;
  const agendadas = state.items.filter(x => x.status === "AGENDADA").length;
  const canceladas = state.items.filter(x => x.status === "CANCELADA").length;

  pills.total.textContent = `Total: ${total}`;
  pills.confirmadas.textContent = `Confirmadas: ${confirmadas}`;
  pills.agendadas.textContent = `Agendadas: ${agendadas}`;
  pills.canceladas.textContent = `Canceladas: ${canceladas}`;

  // tabela
  tbody.innerHTML = "";
  if(items.length === 0){
    emptyState.style.display = "block";
    return;
  }
  emptyState.style.display = "none";

  items.forEach(item => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${formatDateBR(item.data)}</td>
      <td>${item.inicio}–${item.fim}</td>
      <td>
        <div class="cell-title">${escapeHtml(item.nome)}</div>
        <div class="cell-sub">${escapeHtml(item.telefone)}${item.email ? " • " + escapeHtml(item.email) : ""}</div>
      </td>
      <td>
        <div class="cell-title">${escapeHtml(item.medico)}</div>
        <div class="cell-sub">${escapeHtml(item.especialidade)}</div>
      </td>
      <td>${escapeHtml(item.tipo)}</td>
      <td><span class="status ${item.status}">${item.status}</span></td>
      <td class="right">
        <div class="row-actions">
          ${item.status !== "CONFIRMADA" ? `<button class="iconbtn ok" data-act="confirmar" data-id="${item.id}">Confirmar</button>` : ""}
          ${item.status !== "CANCELADA" ? `<button class="iconbtn warn" data-act="cancelar" data-id="${item.id}">Cancelar</button>` : ""}
          <button class="iconbtn" data-act="editar" data-id="${item.id}">Editar</button>
          <button class="iconbtn bad" data-act="excluir" data-id="${item.id}">Excluir</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  // bind actions
  tbody.querySelectorAll("button[data-act]").forEach(btn => {
    btn.addEventListener("click", () => onRowAction(btn.dataset.act, btn.dataset.id));
  });
}

function onRowAction(act, id){
  const item = state.items.find(x => x.id === id);
  if(!item) return;

  if(act === "editar"){
    startEdit(id);
    return;
  }

  if(act === "confirmar"){
    item.status = "CONFIRMADA";
    persist();
    render();
    showToast("Consulta confirmada.");
    return;
  }

  if(act === "cancelar"){
    item.status = "CANCELADA";
    persist();
    render();
    showToast("Consulta cancelada.");
    return;
  }

  if(act === "excluir"){
    const ok = confirm(`Excluir agendamento de ${item.nome} em ${formatDateBR(item.data)}?`);
    if(!ok) return;
    state.items = state.items.filter(x => x.id !== id);
    persist();
    render();
    showToast("Agendamento excluído.");
    return;
  }
}

function clearAll(){
  const ok = confirm("Tem certeza que deseja apagar TODOS os agendamentos?");
  if(!ok) return;
  state.items = [];
  persist();
  render();
  showToast("Tudo limpo.");
}

function persist(){
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.items));
}

function load(){
  try{
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  }catch{
    return [];
  }
}

/* Helpers */

function normalize(s){
  return (s || "")
    .toString()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

function timeToMinutes(hhmm){
  const [h,m] = hhmm.split(":").map(Number);
  return (h*60) + m;
}

function toDateTime(dateISO, timeHHMM){
  const [y,mo,d] = dateISO.split("-").map(Number);
  const [h,m] = timeHHMM.split(":").map(Number);
  return new Date(y, mo-1, d, h, m, 0);
}

function toISODate(d){
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth()+1).padStart(2,"0");
  const dd = String(d.getDate()).padStart(2,"0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatDateBR(iso){
  const [y,m,d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function setError(field, message){
  const el = document.querySelector(`[data-error-for="${field}"]`);
  if(el) el.textContent = message;
}

function clearErrors(){
  document.querySelectorAll("[data-error-for]").forEach(el => el.textContent = "");
}

function showToast(msg){
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove("show"), 2200);
}

function escapeHtml(s){
  return (s ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"
  }[c]));
}

/* Máscaras */

function onCPFInput(e){
  let v = e.target.value.replace(/\D/g,"").slice(0,11);
  v = v.replace(/(\d{3})(\d)/, "$1.$2");
  v = v.replace(/(\d{3})(\d)/, "$1.$2");
  v = v.replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  e.target.value = v;
}

function onPhoneInput(e){
  let v = e.target.value.replace(/\D/g,"").slice(0,11);
  if(v.length <= 10){
    v = v.replace(/(\d{2})(\d)/, "($1) $2");
    v = v.replace(/(\d{4})(\d)/, "$1-$2");
  }else{
    v = v.replace(/(\d{2})(\d)/, "($1) $2");
    v = v.replace(/(\d{5})(\d)/, "$1-$2");
  }
  e.target.value = v;
}
