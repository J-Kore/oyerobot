/* ============================================================================
   voz.js · OyeRobot · SILABOS
   Módulo de voz con motores intercambiables:
     - webspeech : Web Speech API (Android / escritorio / Safari iOS con aviso)
     - whisper   : MediaRecorder + OpenAI Whisper (iPhone/iPad, Chrome iOS)
   Contrato público:
     Voz.iniciar({ alTexto, alEstado, boton, contexto })
     Voz.toggle() · Voz.detener() · Voz.abrirAjustes()
   La clave de OpenAI se guarda SOLO en localStorage y viaja directa del
   dispositivo a api.openai.com. Para sustituir Whisper por otra API basta
   con cambiar el objeto `motorWhisper.transcribir`.
   ============================================================================ */
'use strict';

const Voz = (() => {
  const LS_KEY = 'oyerobot_whisper_key';
  const LS_MOTOR = 'oyerobot_voz_motor';
  const LS_USO = 'oyerobot_whisper_segundos';
  const MAX_GRABACION_MS = 12000;           // tope por grabación (freno de coste)
  const ENDPOINT = 'https://api.openai.com/v1/audio/transcriptions';

  let alTexto = () => {};
  let alEstado = () => {};
  let boton = null;
  let contexto = '';                        // vocabulario para guiar la transcripción
  let motor = null;

  /* ---------- localStorage seguro ---------- */
  const leerLS = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const escribirLS = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

  /* ---------- Detección de plataforma ---------- */
  function esIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
           (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS
  }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  function detectarRuta() {
    const elegido = leerLS(LS_MOTOR);
    if (elegido === 'whisper' && leerLS(LS_KEY)) return 'whisper';
    if (elegido === 'webspeech' && SR) return 'webspeech';
    if (!esIOS() && SR) return 'webspeech';   // Android / escritorio: ruta actual
    if (esIOS()) return 'ios-onboarding';     // iOS: elegir en el modal (Safari o Whisper)
    return 'sin-voz';                         // navegador sin nada: queda el teclado
  }

  /* ============================ MOTOR WEB SPEECH ============================ */
  const motorWebSpeech = {
    nombre: 'webspeech', rec: null, escuchando: false,
    preparar() {
      this.rec = new SR();
      this.rec.lang = 'es-ES';
      this.rec.continuous = false;
      this.rec.interimResults = false;
      this.rec.onresult = (ev) => {
        const t = ev.results[ev.results.length - 1][0].transcript;
        alTexto(t);
      };
      this.rec.onend = () => {
        if (this.escuchando) { try { this.rec.start(); } catch (e) {} }
        pintaBoton();
      };
      this.rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          this.escuchando = false; pintaBoton();
          alEstado('🎙️ Sin permiso o servicio de voz no disponible.' +
                   (esIOS() ? ' En iPhone puedes usar Whisper: toca ⚙️.' : ' Revisa el permiso del micrófono.'));
        }
      };
    },
    toggle() {
      if (!this.rec) this.preparar();
      this.escuchando = !this.escuchando;
      try { this.escuchando ? this.rec.start() : this.rec.stop(); } catch (e) {}
      pintaBoton();
      if (this.escuchando) alEstado('🎙️ Te escucho…');
    },
    detener() {
      if (this.escuchando) { this.escuchando = false; try { this.rec.stop(); } catch (e) {} pintaBoton(); }
    },
  };

  /* ============================ MOTOR WHISPER =============================== */
  const motorWhisper = {
    nombre: 'whisper', rec: null, chunks: [], escuchando: false, timer: null, t0: 0,
    async toggle() {
      if (this.escuchando) { this.detener(); return; }
      if (!leerLS(LS_KEY)) { abrirAjustes('Para usar la voz en iPhone necesitas tu clave de OpenAI.'); return; }
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (e) {
        alEstado('🎙️ Micrófono denegado. Actívalo en Ajustes del navegador, o escribe el comando.');
        return;
      }
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav']
        .find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
      this.chunks = [];
      try {
        this.rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      } catch (e) {
        stream.getTracks().forEach(t => t.stop());
        alEstado('❌ Este navegador no puede grabar audio. Usa el cuadro de texto.');
        return;
      }
      this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
      this.rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const seg = Math.round((Date.now() - this.t0) / 1000);
        escribirLS(LS_USO, String((parseInt(leerLS(LS_USO) || '0', 10) || 0) + seg));
        this.transcribir(mime);
      };
      this.t0 = Date.now();
      this.rec.start();
      this.escuchando = true; pintaBoton();
      alEstado('🔴 Grabando… pulsa otra vez para enviar (máx. 12 s)');
      this.timer = setTimeout(() => this.detener(), MAX_GRABACION_MS);
    },
    detener() {
      clearTimeout(this.timer);
      if (this.rec && this.rec.state !== 'inactive') {
        this.escuchando = false; pintaBoton();
        alEstado('⏳ Transcribiendo…');
        this.rec.stop();
      } else {
        this.escuchando = false; pintaBoton();
      }
    },
    async transcribir(mime) {
      const key = leerLS(LS_KEY);
      if (!key) { abrirAjustes('Falta la clave de OpenAI.'); return; }
      const blob = new Blob(this.chunks, { type: mime || 'audio/mp4' });
      if (blob.size < 1000) { alEstado('🤖 No he oído nada. Mantén la grabación mientras hablas.'); return; }
      const ext = (mime.includes('mp4') || mime.includes('mpeg')) ? 'mp4' : mime.includes('wav') ? 'wav' : 'webm';
      const fd = new FormData();
      fd.append('file', blob, 'voz.' + ext);
      fd.append('model', 'whisper-1');
      fd.append('language', 'es');
      if (contexto) fd.append('prompt', contexto);  // guía el vocabulario del juego
      try {
        const r = await fetch(ENDPOINT, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + key },
          body: fd,
        });
        if (r.status === 401) {
          abrirAjustes('❌ La clave no es válida (error 401). Revísala y guárdala de nuevo.');
          return;
        }
        if (r.status === 429) { alEstado('⏳ Límite de la API alcanzado (429). Espera un momento.'); return; }
        if (!r.ok) { alEstado('❌ Error del servicio de voz (' + r.status + '). Inténtalo otra vez.'); return; }
        const j = await r.json();
        if (j.text && j.text.trim()) alTexto(j.text);
        else alEstado('🤖 No he entendido nada. Repite, por favor.');
      } catch (e) {
        alEstado('📡 Sin conexión: no he podido enviar el audio. Comprueba tu internet.');
      }
    },
  };

  /* ============================ UI: BOTÓN Y MODAL =========================== */
  function pintaBoton() {
    if (!boton) return;
    const esc = motor && motor.escuchando;
    boton.classList.toggle('escuchando', !!esc);
    if (!motor) { boton.disabled = true; boton.textContent = '🎤 (no disponible)'; return; }
    boton.disabled = false;
    if (motor.nombre === 'whisper') boton.textContent = esc ? '🔴 Enviar' : '🎤 Grabar';
    else boton.textContent = esc ? '🎙️ Escuchando…' : '🎤 Hablar';
  }

  function usoTexto() {
    const seg = parseInt(leerLS(LS_USO) || '0', 10) || 0;
    const eur = (seg / 60 * 0.006).toFixed(3);
    return `Uso acumulado: ${Math.floor(seg / 60)} min ${seg % 60} s · coste estimado ~$${eur}`;
  }

  function abrirAjustes(mensaje) {
    const modal = document.getElementById('vozModal');
    if (!modal) return;
    document.getElementById('vozModalMsg').textContent = mensaje || '';
    document.getElementById('vozModalSafari').style.display = SR ? 'flex' : 'none';
    const k = leerLS(LS_KEY);
    document.getElementById('vozKey').value = k || '';
    document.getElementById('vozUsoInfo').textContent = leerLS(LS_KEY) ? usoTexto() : '';
    modal.style.display = 'flex';
  }
  function cerrarAjustes() {
    const modal = document.getElementById('vozModal');
    if (modal) modal.style.display = 'none';
  }

  function elegirMotor(nombre) {
    if (nombre === 'webspeech' && SR) {
      motor = motorWebSpeech;
      escribirLS(LS_MOTOR, 'webspeech');
      if (esIOS()) alEstado('🍏 Voz nativa de Safari activada. Si falla o se corta, toca ⚙️ y prueba Whisper.');
    } else if (nombre === 'whisper') {
      motor = motorWhisper;
      escribirLS(LS_MOTOR, 'whisper');
      alEstado('🎤 Whisper activado: pulsa «Grabar», habla, y pulsa «Enviar».');
    }
    pintaBoton();
  }

  function conectarModal() {
    const modal = document.getElementById('vozModal');
    if (!modal) return;
    document.getElementById('vozModalSafari').addEventListener('click', () => {
      elegirMotor('webspeech'); cerrarAjustes();
    });
    document.getElementById('vozGuardarKey').addEventListener('click', () => {
      const v = document.getElementById('vozKey').value.trim();
      if (!v || !v.startsWith('sk-')) {
        document.getElementById('vozModalMsg').textContent = 'La clave debe empezar por «sk-». Cópiala de platform.openai.com.';
        return;
      }
      escribirLS(LS_KEY, v);
      elegirMotor('whisper');
      cerrarAjustes();
    });
    document.getElementById('vozBorrarKey').addEventListener('click', () => {
      try { localStorage.removeItem(LS_KEY); localStorage.removeItem(LS_USO); } catch (e) {}
      document.getElementById('vozKey').value = '';
      document.getElementById('vozUsoInfo').textContent = '';
      document.getElementById('vozModalMsg').textContent = 'Clave borrada de este dispositivo.';
    });
    document.getElementById('vozModalCerrar').addEventListener('click', cerrarAjustes);
  }

  /* ============================ API PÚBLICA ================================ */
  function iniciar(opts) {
    alTexto = opts.alTexto || alTexto;
    alEstado = opts.alEstado || alEstado;
    boton = opts.boton || null;
    contexto = opts.contexto || '';
    conectarModal();

    const ruta = detectarRuta();
    if (ruta === 'webspeech') { motor = motorWebSpeech; }
    else if (ruta === 'whisper') { motor = motorWhisper; }
    else if (ruta === 'ios-onboarding') {
      motor = SR ? motorWebSpeech : motorWhisper;   // provisional hasta que elija
      const gear = document.getElementById('btnVozAjustes');
      if (gear) gear.style.display = 'inline-block';
      abrirAjustes('');   // onboarding al primer uso en iOS
    } else {
      motor = null;
      alEstado('Tu navegador no soporta voz: usa el cuadro de texto para escribir los comandos.');
    }
    if (esIOS()) {
      const gear = document.getElementById('btnVozAjustes');
      if (gear) { gear.style.display = 'inline-block'; gear.addEventListener('click', () => abrirAjustes('')); }
    }
    pintaBoton();
  }

  return {
    iniciar,
    toggle: () => { if (motor) motor.toggle(); else abrirAjustes(''); },
    detener: () => { if (motor && motor.detener) motor.detener(); },
    abrirAjustes: () => abrirAjustes(''),
    _interno: { detectarRuta, esIOS, elegirMotor, motorWhisper, motorWebSpeech }, // pruebas
  };
})();
