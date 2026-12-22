/* Regras de agendamento, sem tela. Usado pelo index.html e por testes/regras.test.mjs.
   Datas são 'AAAA-MM-DD' (hora local) e horas são minutos desde 0h. "agora" = {data, min}. */
(function (raiz) {
  const p2 = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const obj = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
  const mais = (s, n) => { const d = obj(s); d.setDate(d.getDate() + n); return iso(d); };
  const dow = s => obj(s).getDay();
  const agoraReal = () => { const d = new Date(); return { data: iso(d), min: d.getHours() * 60 + d.getMinutes() }; };
  const comecou = (a, agora) => a.data < agora.data || (a.data === agora.data && a.ini <= agora.min);

  function novo() {
    return {
      v: 2, seq: 1,
      cfg: { dur: 40, intervalo: 10, desloc: 30, prazoH: 12, link: 'https://example.com/aula-online', local: 'Rua de Exemplo, 123, sala 2',
        // cobrança: tudo exemplo, a Laura define
        valorAvulsa: 100, pacoteN: 4, valorPacote: 400, valorMes: 400, vencDia: 10, avisoSaldo: 1, faltaCobra: 1, tardioCobra: 1 },
      // agenda aberta por dia da semana: 0 = domingo
      disp: { 0: [], 1: [[480, 720], [840, 1200]], 2: [[480, 720], [840, 1200]], 3: [[480, 720], [840, 1200]], 4: [[480, 720], [840, 1200]], 5: [[480, 720], [840, 1080]], 6: [[540, 720]] },
      bloqueios: [], alunos: [], fixos: [], excecoes: {}, aulas: [], presenca: {},
      lanc: {}, pacotes: [], meses: {}
    };
  }
  const id = (D, p) => p + (D.seq++);

  /* Todas as aulas de uma data. Aula fixa é calculada; só a exceção da semana fica gravada. */
  function aulasDoDia(D, data, comCanceladas) {
    const out = [], w = dow(data);
    for (const f of D.fixos) {
      if (f.dow !== w || data < f.desde || (f.ate && data > f.ate)) continue;
      const k = f.id + '|' + data, ex = D.excecoes[k];
      if (ex && (!comCanceladas || ex.tipo === 'remarcada')) continue;
      out.push({ id: k, fixoId: f.id, alunoId: f.alunoId, data, ini: f.ini, dur: f.dur, modo: f.modo, fixa: true, st: ex ? 'cancelada' : 'marcada', presenca: D.presenca[k] || null });
    }
    for (const a of D.aulas) {
      if (a.data !== data || (a.st !== 'marcada' && !comCanceladas)) continue;
      out.push({ ...a, fixa: false, presenca: D.presenca[a.id] || null });
    }
    return out.sort((x, y) => x.ini - y.ini);
  }
  function acha(D, aulaId) {
    if (aulaId.includes('|')) return aulasDoDia(D, aulaId.split('|')[1], true).find(a => a.id === aulaId) || null;
    const a = D.aulas.find(x => x.id === aulaId);
    return a ? { ...a, fixa: false, presenca: D.presenca[a.id] || null } : null;
  }

  /* Entre duas aulas vale o intervalo; se uma delas é presencial, vale o deslocamento quando for maior. */
  const folgaEntre = (a, b, cfg) => a.modo === 'presencial' || b.modo === 'presencial' ? Math.max(cfg.intervalo, cfg.desloc) : cfg.intervalo;
  function choca(a, b, cfg) {
    const folga = folgaEntre(a, b, cfg);
    return a.ini < b.ini + b.dur + folga && b.ini < a.ini + a.dur + folga;
  }
  const conflito = (D, nova, ignorar) => aulasDoDia(D, nova.data).find(a => a.id !== ignorar && choca(a, nova, D.cfg)) || null;
  const bloqueada = (D, data) => D.bloqueios.includes(data);
  const dentro = (D, data, ini, dur) => (D.disp[dow(data)] || []).some(([a, b]) => ini >= a && ini + dur <= b);

  function porque(D, n, agora, ignorar) {
    if (comecou(n, agora)) return 'Esse horário já passou.';
    if (bloqueada(D, n.data)) return 'Essa data está bloqueada.';
    if (!dentro(D, n.data, n.ini, n.dur)) return 'Esse horário não está liberado.';
    if (conflito(D, n, ignorar)) return 'Esse horário acabou de ser ocupado. Escolha outro.';
    return null;
  }
  /* Anda pelo período de aula em aula (duração + intervalo). Ao bater numa aula já marcada,
     recomeça logo depois dela, para não perder vaga. Nada passa do fim do período. */
  function encaixes(faixas, ocupadas, n, cfg) {
    const out = [];
    for (const [a, b] of faixas) for (let m = a; m + n.dur <= b;) {
      const c = ocupadas.find(o => choca(o, { ...n, ini: m }, cfg));
      if (c) { m = Math.max(m + 1, c.ini + c.dur + folgaEntre(c, n, cfg)); continue; }
      out.push(m); m += n.dur + cfg.intervalo;
    }
    return out;
  }
  function livres(D, data, modo, agora, ignorar) {
    if (data < agora.data || bloqueada(D, data)) return [];
    const orig = ignorar ? acha(D, ignorar) : null, dur = orig ? orig.dur : D.cfg.dur;
    return encaixes(D.disp[dow(data)] || [], aulasDoDia(D, data).filter(a => a.id !== ignorar), { dur, modo }, D.cfg)
      .filter(m => !comecou({ data, ini: m }, agora) && !(orig && orig.data === data && orig.ini === m && orig.modo === modo));
  }
  /* Horas da agenda aberta que cabem como fixo toda semana. */
  function livresFixo(D, w, modo, agora) {
    const oc = D.fixos.filter(f => f.dow === w && !f.ate);
    return encaixes(D.disp[w] || [], oc, { dur: D.cfg.dur, modo }, D.cfg).filter(m => !choqueFixo(D, { dow: w, ini: m, dur: D.cfg.dur, modo, desde: inicioFixo(w, m, agora) }));
  }

  function marcar(D, { alunoId, data, ini, modo }, agora) {
    const n = { data, ini, dur: D.cfg.dur, modo }, erro = porque(D, n, agora);
    if (erro) return { erro };
    const a = { id: id(D, 'a'), alunoId, ...n, st: 'marcada' };
    D.aulas.push(a); return { ok: true, id: a.id };
  }
  function foraDoPrazo(D, a, agora) {
    const dias = Math.round((obj(a.data) - obj(agora.data)) / 864e5);
    return dias * 1440 + a.ini - agora.min < D.cfg.prazoH * 60;
  }
  /* O prazo só limita o aluno; a professora sempre pode mexer em aula que não começou. */
  function podeMexer(D, a, agora, ator) {
    if (!a || a.st !== 'marcada') return 'Essa aula não está mais marcada.';
    if (comecou(a, agora)) return 'Essa aula já começou ou já passou.';
    if (ator === 'aluno') {
      if (foraDoPrazo(D, a, agora)) return 'prazo';
    }
    return null;
  }
  /* aPedido: o aluno pediu à Laura depois do prazo. Se foi ela que precisou cancelar, nunca cobra. */
  function cancelar(D, aulaId, agora, ator, aPedido) {
    const a = acha(D, aulaId), erro = podeMexer(D, a, agora, ator);
    if (erro) return { erro };
    lancar(D, a, aPedido && D.cfg.tardioCobra && foraDoPrazo(D, a, agora) ? 'tardio' : null);
    if (a.fixa) D.excecoes[aulaId] = { tipo: 'cancelada' };
    else D.aulas.find(x => x.id === aulaId).st = 'cancelada';
    return { ok: true };
  }
  function remarcar(D, aulaId, { data, ini, modo }, agora, ator) {
    const a = acha(D, aulaId), trava = podeMexer(D, a, agora, ator);
    if (trava) return { erro: trava };
    if (a.data === data && a.ini === ini && a.modo === modo) return { erro: 'A aula já está nesse horário.' };
    const n = { data, ini, dur: a.dur, modo }, erro = porque(D, n, agora, aulaId);
    if (erro) return { erro };
    if (!a.fixa) { Object.assign(D.aulas.find(x => x.id === aulaId), n); moverLanc(D, aulaId, aulaId, n); return { ok: true, id: aulaId }; }
    const nova = { id: id(D, 'a'), alunoId: a.alunoId, ...n, st: 'marcada', deFixo: aulaId };
    D.aulas.push(nova); D.excecoes[aulaId] = { tipo: 'remarcada', para: nova.id }; moverLanc(D, aulaId, nova.id, n);
    return { ok: true, id: nova.id };
  }

  /* Horário fixo: a professora pode usar hora fora da agenda aberta, mas nunca em cima de outra aula. */
  function inicioFixo(w, ini, agora) {
    let d = agora.data;
    while (dow(d) !== w || comecou({ data: d, ini }, agora)) d = mais(d, 1);
    return d;
  }
  function choqueFixo(D, f) {
    const o = D.fixos.find(x => x.dow === f.dow && (!x.ate || x.ate >= f.desde) && choca(x, f, D.cfg));
    if (o) return { alunoId: o.alunoId, fixo: true };
    const a = D.aulas.filter(x => x.st === 'marcada' && x.data >= f.desde && dow(x.data) === f.dow && choca(x, f, D.cfg)).sort((x, y) => x.data < y.data ? -1 : 1)[0];
    return a ? { alunoId: a.alunoId, data: a.data } : null;
  }
  function criarFixo(D, { alunoId, dow: w, ini, modo, desde }, agora) {
    const f = { alunoId, dow: w, ini, dur: D.cfg.dur, modo, desde: desde || inicioFixo(w, ini, agora), ate: null };
    const choque = choqueFixo(D, f);
    if (choque) return { erro: 'Esse horário fixo bate com outra aula.', choque };
    f.id = id(D, 'f'); D.fixos.push(f);
    for (const b of D.bloqueios) if (b >= f.desde && dow(b) === w) D.excecoes[f.id + '|' + b] = { tipo: 'cancelada' };
    return { ok: true, id: f.id, primeira: f.desde };
  }
  /* Encerra daqui para a frente; o que já aconteceu continua no histórico. */
  function encerrarFixo(D, fixoId, agora) {
    const f = D.fixos.find(x => x.id === fixoId); if (!f) return { erro: 'Horário não encontrado.' };
    f.ate = dow(agora.data) === f.dow && f.ini <= agora.min ? agora.data : mais(agora.data, -1);
    return { ok: true };
  }

  function definirDia(D, w, faixas) {
    const fs = faixas.map(f => [...f]).sort((a, b) => a[0] - b[0]);
    if (fs.some(([a, b]) => !(b > a))) return { erro: 'O fim precisa ser depois do começo.' };
    if (fs.some((f, i) => i && f[0] < fs[i - 1][1])) return { erro: 'Dois períodos do mesmo dia estão se cruzando.' };
    D.disp[w] = fs; return { ok: true };
  }
  function bloquear(D, data, agora) {
    if (!/^\d{4}-\d\d-\d\d$/.test(data)) return { erro: 'Escolha uma data.' };
    if (data < agora.data) return { erro: 'Essa data já passou.' };
    if (bloqueada(D, data)) return { erro: 'Essa data já está bloqueada.' };
    D.bloqueios.push(data); D.bloqueios.sort(); return { ok: true, aulas: aulasDoDia(D, data) };
  }
  const desbloquear = (D, data) => { D.bloqueios = D.bloqueios.filter(b => b !== data); };
  function marcarPresenca(D, aulaId, v, agora) {
    const a = acha(D, aulaId);
    if (!a || a.st !== 'marcada') return { erro: 'Essa aula não está mais marcada.' };
    if (!comecou(a, agora)) return { erro: 'Dá para marcar presença quando a aula começar.' };
    if (v) D.presenca[aulaId] = v; else delete D.presenca[aulaId];
    lancar(D, a, v === 'veio' || (v === 'falta' && D.cfg.faltaCobra) ? v : null);
    return { ok: true };
  }
  function periodo(D, de, n, comCanceladas) {
    const out = []; for (let k = 0; k < n; k++) out.push(...aulasDoDia(D, mais(de, k), comCanceladas)); return out;
  }

  /* ---------- cobrança: só controle, nenhum pagamento de verdade ----------
     D.lanc[aulaId] é o lançamento da aula. Como a chave é a aula, ela nunca conta duas vezes,
     e o plano fica congelado ali: trocar de plano depois não mexe no que passou. */
  const mesDe = d => d.slice(0, 7);
  const proxMes = m => { const [a, n] = m.split('-').map(Number); return n === 12 ? (a + 1) + '-01' : a + '-' + p2(n + 1); };
  const aluno = (D, i) => D.alunos.find(a => a.id === i);
  function planoEm(D, alunoId, data) {
    const ps = (aluno(D, alunoId) || {}).planos || []; let r = ps[0];
    for (const p of ps) if (p.desde <= data) r = p;
    return r ? r.tipo : 'avulsa';
  }
  function trocarPlano(D, alunoId, tipo, agora) {
    if (!['avulsa', 'pacote', 'mes'].includes(tipo)) return { erro: 'Plano desconhecido.' };
    const a = aluno(D, alunoId), ps = a.planos = a.planos || [], u = ps[ps.length - 1];
    if (u && u.tipo === tipo) return { ok: true };
    if (u && u.desde === agora.data) { u.tipo = tipo; if (ps.length > 1 && ps[ps.length - 2].tipo === tipo) ps.pop(); }
    else ps.push({ tipo, desde: agora.data });
    return { ok: true };
  }
  function lancar(D, a, motivo) {
    const e = D.lanc[a.id];
    if (motivo && e) e.motivo = motivo;
    else if (motivo) { const tipo = planoEm(D, a.alunoId, a.data); D.lanc[a.id] = { alunoId: a.alunoId, data: a.data, ini: a.ini, tipo, motivo, pago: false, valor: tipo === 'avulsa' ? D.cfg.valorAvulsa : 0 }; }
    else if (e && e.tipo === 'avulsa' && e.pago) e.motivo = null; // já foi paga: não some, vira algo a combinar
    else delete D.lanc[a.id];
  }
  function moverLanc(D, de, para, n) { const e = D.lanc[de]; if (!e) return; delete D.lanc[de]; D.lanc[para] = { ...e, data: n.data, ini: n.ini }; }
  /* Avulsa pode ser paga antes da aula. */
  function pagarAula(D, aulaId, pago, agora) {
    let e = D.lanc[aulaId];
    if (!e) {
      const a = acha(D, aulaId);
      if (!a || a.st !== 'marcada' || planoEm(D, a.alunoId, a.data) !== 'avulsa') return { erro: 'Essa aula não é cobrada como avulsa.' };
      if (!pago) return { ok: true };
      e = D.lanc[aulaId] = { alunoId: a.alunoId, data: a.data, ini: a.ini, tipo: 'avulsa', motivo: null, valor: D.cfg.valorAvulsa };
    }
    if (e.tipo !== 'avulsa') return { erro: 'Essa aula não é cobrada como avulsa.' };
    e.pago = !!pago; e.pagoEm = pago ? agora.data : null;
    if (!pago && !e.motivo) delete D.lanc[aulaId];
    return { ok: true };
  }
  /* Tira a cobrança de falta ou cancelamento tardio; no pacote, a aula volta para o saldo. */
  function dispensarAula(D, aulaId) {
    const e = D.lanc[aulaId]; if (!e || !['falta', 'tardio'].includes(e.motivo) || e.pago) return { erro: 'Não há o que dispensar aqui.' };
    delete D.lanc[aulaId]; return { ok: true };
  }
  function situacaoAula(D, a) {
    const e = D.lanc[a.id]; if (e) return e.tipo !== 'avulsa' ? e.tipo : e.pago ? 'paga' : 'apagar';
    if (a.st !== 'marcada') return null;
    if (a.presenca === 'falta') return 'naocobrada';
    const p = planoEm(D, a.alunoId, a.data); return p === 'avulsa' ? 'apagar' : p;
  }
  function novoPacote(D, alunoId, n, valor, pago, agora) {
    if (!Number.isInteger(n) || n < 1 || n > 100) return { erro: 'O pacote precisa ter de 1 a 100 aulas.' };
    if (!(valor >= 0)) return { erro: 'Confira o valor.' };
    const p = { id: id(D, 'k'), alunoId, n, valor, data: agora.data, pago: !!pago, pagoEm: pago ? agora.data : null };
    D.pacotes.push(p); return { ok: true, id: p.id };
  }
  /* Pode ficar negativo: aula dada além do pacote é abatida do próximo. */
  function saldo(D, alunoId) {
    const total = D.pacotes.filter(p => p.alunoId === alunoId).reduce((t, p) => t + p.n, 0);
    const usadas = Object.values(D.lanc).filter(e => e.alunoId === alunoId && e.tipo === 'pacote').length, s = total - usadas;
    return { total, usadas, saldo: s, aviso: s < 0 ? 'passou' : s === 0 ? (total ? 'zerou' : 'sem') : s <= D.cfg.avisoSaldo ? 'acabando' : null };
  }
  function pagarPacote(D, pid, pago, agora) { const p = D.pacotes.find(x => x.id === pid); if (!p) return { erro: 'Pacote não encontrado.' }; p.pago = !!pago; p.pagoEm = pago ? agora.data : null; return { ok: true }; }
  function tirarPacote(D, pid) {
    const p = D.pacotes.find(x => x.id === pid); if (!p) return { erro: 'Pacote não encontrado.' };
    if (p.pago) return { erro: 'Pacote pago não pode ser removido.' };
    if (saldo(D, p.alunoId).saldo < p.n) return { erro: 'Já há aulas usadas neste pacote.' };
    D.pacotes = D.pacotes.filter(x => x !== p); return { ok: true };
  }
  /* Meses em que o aluno esteve no plano mensal, até o mês atual, mais os que já têm registro. */
  function meses(D, alunoId, agora) {
    const a = aluno(D, alunoId), ps = (a && a.planos) || [], set = new Set(), dia = (a && a.venc) || D.cfg.vencDia;
    ps.forEach((p, i) => { if (p.tipo !== 'mes') return; const fim = mesDe(ps[i + 1] ? mais(ps[i + 1].desde, -1) : agora.data); for (let m = mesDe(p.desde); m <= fim; m = proxMes(m)) set.add(m); });
    for (const k in D.meses) if (k.startsWith(alunoId + '|')) set.add(k.split('|')[1]);
    return [...set].sort().map(m => { const r = D.meses[alunoId + '|' + m] || {}, venc = r.venc || m + '-' + p2(dia);
      return { id: alunoId + '|' + m, alunoId, mes: m, venc, valor: r.pago ? r.valor : D.cfg.valorMes, pago: !!r.pago, pagoEm: r.pagoEm || null, st: r.pago ? 'pago' : r.dispensado ? 'dispensado' : agora.data > venc ? 'vencido' : 'aberto' }; });
  }
  function marcarMes(D, k, st, agora) {
    const [al, m] = k.split('|'), x = meses(D, al, agora).find(y => y.mes === m); if (!x) return { erro: 'Mês não encontrado.' };
    if (st === 'pago') D.meses[k] = { pago: true, pagoEm: agora.data, valor: D.cfg.valorMes, venc: x.venc };
    else if (st === 'dispensado') D.meses[k] = { dispensado: true, venc: x.venc };
    else D.meses[k] = { venc: x.venc };
    return { ok: true };
  }
  function pendencias(D, agora) {
    const o = [];
    for (const [k, e] of Object.entries(D.lanc)) if (e.tipo === 'avulsa' && e.motivo && !e.pago) o.push({ tipo: 'aula', id: k, alunoId: e.alunoId, valor: e.valor, data: e.data, motivo: e.motivo });
    for (const p of D.pacotes) if (!p.pago) o.push({ tipo: 'pacote', id: p.id, alunoId: p.alunoId, valor: p.valor, data: p.data, n: p.n });
    for (const a of D.alunos) for (const m of meses(D, a.id, agora)) if (m.st === 'aberto' || m.st === 'vencido') o.push({ tipo: 'mes', id: m.id, alunoId: a.id, valor: m.valor, data: m.venc, mes: m.mes, vencido: m.st === 'vencido' });
    return o.sort((x, y) => x.data < y.data ? -1 : 1);
  }

  /* 15 alunos inventados, sempre montados em volta do dia de hoje e pelas mesmas funções do app:
     por isso os saldos batem com o histórico e nada se sobrepõe. */
  function exemplo(agora) {
    const D = novo(), h = agora.data, antes = mais(h, -28), zero = { data: mais(h, -30), min: 0 }, P = {};
    D.geradoEm = h;
    const PLANOS = { Bianca: 'mes', Caio: 'mes', Marina: 'pacote', Helena: 'pacote', 'Otávio': 'pacote', Rafael: 'avulsa', 'Júlia': 'avulsa', Davi: 'avulsa',
      Lorena: 'mes', Murilo: 'mes', Sabrina: 'pacote', 'Téo': 'avulsa', Vicente: 'pacote', Yasmin: 'pacote', Igor: 'avulsa' };
    for (const n in PLANOS) { P[n] = id(D, 'p'); D.alunos.push({ id: P[n], nome: n, zap: '', planos: [{ tipo: PLANOS[n], desde: zero.data }] }); }
    aluno(D, P.Caio).venc = 5; aluno(D, P.Murilo).venc = 28;
    let folga = mais(h, 11); while ([0, 6].includes(dow(folga))) folga = mais(folga, 1);
    D.bloqueios.push(folga);
    const ON = 'online', PR = 'presencial';
    for (const [n, w, ini, modo] of [['Caio', 1, 480, PR], ['Lorena', 1, 630, ON], ['Murilo', 1, 940, ON], ['Helena', 1, 1140, ON], ['Davi', 2, 580, ON], ['Vicente', 2, 840, PR], ['Bianca', 2, 1090, ON],
      ['Murilo', 3, 480, ON], ['Helena', 3, 940, ON], ['Yasmin', 3, 1140, PR], ['Caio', 4, 480, PR], ['Lorena', 4, 1040, ON], ['Bianca', 4, 1090, ON], ['Otávio', 5, 580, PR]]) {
      const de = n === 'Yasmin' ? mais(h, 1) : antes; // Yasmin acabou de entrar
      criarFixo(D, { alunoId: P[n], dow: w, ini, modo, desde: mais(de, (w - dow(de) + 7) % 7) }, agora);
    }
    // quem marca quando quer: semana s (0 = os próximos 7 dias), sorteio fixo
    let sem = 11; const sorte = n => (sem = sem * 16807 % 2147483647) % n;
    const avulsa = (n, s, min, modo) => {
      for (let k = 0; k < 20; k++) {
        const d = mais(h, s * 7 + min + sorte(7 - min)); if (periodo(D, d, 1).some(a => a.alunoId === P[n])) continue;
        const l = livres(D, d, modo, zero); if (l.length) return marcar(D, { alunoId: P[n], data: d, ini: l[sorte(l.length)], modo }, zero).id;
      }
    };
    for (let s = -4; s < 4; s++) {
      if (s >= -3) avulsa('Marina', s, s < 0 ? 0 : 1, ON);
      if (s >= -2) avulsa('Sabrina', s, s < 0 ? 0 : 1, s % 2 ? PR : ON);
      for (const [n, modo] of [['Rafael', ON], ['Júlia', PR], ['Téo', ON], ['Igor', ON]]) { avulsa(n, s, 0, modo); avulsa(n, s, 0, ON); }
    }
    // remarcações e cancelamentos, no passado e daqui para a frente
    const de = (n, i, k) => periodo(D, i, k).filter(a => a.alunoId === P[n]);
    const move = (a, quem, q) => { for (let k = 1; k < 7; k++) { const d = mais(a.data, k); if (a.data < h && d >= h) return; const l = livres(D, d, a.modo, q); if (l.length) return remarcar(D, a.id, { data: d, ini: l[l.length - 1], modo: a.modo }, q, quem); } };
    const vesp = a => ({ data: mais(a.data, -2), min: 0 });
    let a = de('Lorena', antes, 14)[1]; move(a, 'aluno', vesp(a));
    a = de('Helena', antes, 14)[1]; cancelar(D, a.id, vesp(a), 'aluno');
    a = de('Davi', mais(h, -14), 7)[0]; cancelar(D, a.id, { data: a.data, min: 0 }, 'prof', true); // pediu em cima da hora
    a = de('Igor', mais(h, -14), 7)[0]; if (a) cancelar(D, a.id, vesp(a), 'prof');
    a = de('Vicente', mais(h, 2), 7)[0]; move(a, 'prof', agora);
    a = de('Murilo', mais(h, 2), 7)[0]; cancelar(D, a.id, agora, 'prof');
    // presença até ontem; duas ficam por marcar
    const pass = periodo(D, antes, 28), pend = pass.filter(x => aluno(D, x.alunoId).planos[0].tipo !== 'pacote').slice(-2).map(x => x.id);
    pass.filter(x => !pend.includes(x.id)).forEach((x, i) => marcarPresenca(D, x.id, i % 9 === 5 ? 'falta' : 'veio', agora));
    // pagamentos
    const pac = (n, q, pago) => novoPacote(D, P[n], q, q * 100, pago, { data: antes });
    pac('Marina', 4, true); pac('Otávio', 4, true); pac('Helena', 8, true); pac('Helena', 4, true); pac('Vicente', 8, true); pac('Sabrina', 4, false);
    novoPacote(D, P.Yasmin, 4, 400, true, agora);
    for (const [k, e] of Object.entries(D.lanc)) if (e.tipo === 'avulsa' && e.data < mais(h, -7) && e.motivo !== 'tardio') pagarAula(D, k, true, { data: e.data });
    a = de('Igor', mais(h, 1), 14)[0]; if (a) pagarAula(D, a.id, true, agora);
    for (const n of ['Bianca', 'Lorena', 'Caio', 'Murilo']) for (const m of meses(D, P[n], agora)) if (m.mes < mesDe(h) || n === 'Bianca' || n === 'Lorena') marcarMes(D, m.id, 'pago', { data: m.venc < h ? m.venc : h });
    return D;
  }

  const R = { iso, obj, mais, dow, agoraReal, comecou, novo, exemplo, aulasDoDia, acha, choca, conflito, bloqueada, dentro, encaixes, livres, livresFixo, marcar, podeMexer, cancelar, remarcar, inicioFixo, choqueFixo, criarFixo, encerrarFixo, definirDia, bloquear, desbloquear, marcarPresenca, periodo, foraDoPrazo, planoEm, trocarPlano, pagarAula, dispensarAula, situacaoAula, novoPacote, saldo, pagarPacote, tirarPacote, meses, marcarMes, pendencias };
  if (typeof module !== 'undefined' && module.exports) module.exports = R; else raiz.Regras = R;
})(typeof window !== 'undefined' ? window : globalThis);
