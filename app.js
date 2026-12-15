// Elementos del DOM
const cameraInput = document.getElementById('cameraInput');
const galleryInput = document.getElementById('galleryInput');
const btnCamera = document.getElementById('btnCamera');
const btnGallery = document.getElementById('btnGallery');
const btnAnalyze = document.getElementById('btnAnalyze');
const btnRemoveImage = document.getElementById('btnRemoveImage');
const btnReset = document.getElementById('btnReset');
const btnSpeakResult = document.getElementById('btnSpeakResult');

const placeholderUI = document.getElementById('placeholderUI');
const previewContainer = document.getElementById('previewContainer');
const previewImage = document.getElementById('previewImage');
const uploadSection = document.getElementById('uploadSection');
const loadingSection = document.getElementById('loadingSection');
const resultsSection = document.getElementById('resultsSection');

const notWasteAlert = document.getElementById('notWasteAlert');
const notWasteMessage = document.getElementById('notWasteMessage');
const resultCard = document.getElementById('resultCard');

const resultCategory = document.getElementById('resultCategory');
const resultName = document.getElementById('resultName');
const statusBadge = document.getElementById('statusBadge');
const materialsList = document.getElementById('materialsList');
const hazardousList = document.getElementById('hazardousList');
const disposalGuide = document.getElementById('disposalGuide');
const safetyWarnings = document.getElementById('safetyWarnings');
const envValue = document.getElementById('envValue');

// Controles Modo Escáner IoT (EcoScan)
const btnToggleIoT = document.getElementById('btnToggleIoT');
const btnTriggerIoT = document.getElementById('btnTriggerIoT');
const toggleAutoSpeak = document.getElementById('toggleAutoSpeak');
const iotStatusDot = document.getElementById('iotStatusDot');
const iotStatusText = document.getElementById('iotStatusText');
const iotSourceBadge = document.getElementById('iotSourceBadge');
const iotPhotoCard = document.getElementById('iotPhotoCard');
const iotCapturedImage = document.getElementById('iotCapturedImage');
const iotPhotoTimestamp = document.getElementById('iotPhotoTimestamp');

let currentBase64 = null;
let currentMimeType = 'image/jpeg';

let iotLiveActive = false;
let iotPollTimer = null;
let iotHeartbeatTimer = null;
let lastSeenIoTId = null;
let iotCapturePending = false;
let iotCaptureTimeout = null;
let iotDeviceOnline = false;

let lastRenderedData = null;
let isSpeaking = false;
let currentUtterance = null;
let autoSpeakIoT = localStorage.getItem('ecotech_auto_speak') === 'true';

// Registrar Service Worker para PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(err => console.log('SW registration error:', err));
  });
}

// Eventos de botones
btnCamera.addEventListener('click', () => cameraInput.click());
btnGallery.addEventListener('click', () => galleryInput.click());

cameraInput.addEventListener('change', handleFileSelect);
galleryInput.addEventListener('change', handleFileSelect);

btnRemoveImage.addEventListener('click', resetSelection);
btnReset.addEventListener('click', resetAll);
btnAnalyze.addEventListener('click', analyzeImage);

if (btnToggleIoT) {
  btnToggleIoT.addEventListener('click', toggleIoTLiveMode);
}
if (btnTriggerIoT) {
  btnTriggerIoT.addEventListener('click', triggerIoTCapture);
}
if (btnSpeakResult) {
  btnSpeakResult.addEventListener('click', toggleSpeakResult);
}
if (toggleAutoSpeak) {
  toggleAutoSpeak.checked = autoSpeakIoT;
  toggleAutoSpeak.addEventListener('change', () => {
    autoSpeakIoT = toggleAutoSpeak.checked;
    localStorage.setItem('ecotech_auto_speak', String(autoSpeakIoT));
    if (autoSpeakIoT) {
      primeSpeechSynthesis();
      if (typeof window.showToast === 'function') {
        window.showToast('🔊 Modo presentación activado: lectura automática al recibir foto IoT.');
      }
    } else {
      stopSpeaking();
    }
  });
}

// Monitor automático de estado "En línea / Desconectada" al abrir la página
window.addEventListener('load', () => {
  checkIoTHeartbeat();
  iotHeartbeatTimer = setInterval(() => {
    if (!iotLiveActive) checkIoTHeartbeat();
  }, 3500);
});

window.addEventListener('beforeunload', stopSpeaking);

// ================= LECTURA EN VOZ ALTA Y MODO PRESENTACIÓN =================
function primeSpeechSynthesis() {
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.getVoices();
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
  } catch (_) {}
}

function setSpeakButtonState(speaking) {
  isSpeaking = speaking;
  if (!btnSpeakResult) return;
  if (speaking) {
    btnSpeakResult.innerHTML = '<span>⏹️ Detener lectura en voz alta</span>';
    btnSpeakResult.className = 'w-full py-3.5 px-4 rounded-2xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/45 font-bold text-sm sm:text-base flex items-center justify-center gap-2 active:scale-95 transition shadow-md cursor-pointer';
  } else {
    btnSpeakResult.innerHTML = '<span>🔊 Escuchar diagnóstico en voz alta</span>';
    btnSpeakResult.className = 'w-full py-3.5 px-4 rounded-2xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/40 font-bold text-sm sm:text-base flex items-center justify-center gap-2 active:scale-95 transition shadow-md cursor-pointer';
  }
}

function stopSpeaking() {
  if ('speechSynthesis' in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
    window.speechSynthesis.cancel();
  }
  currentUtterance = null;
  setSpeakButtonState(false);
}

function getBestSpanishVoice() {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  return (
    voices.find(v => v.lang && v.lang.toLowerCase() === 'es-co') ||
    voices.find(v => v.lang && v.lang.toLowerCase().startsWith('es-419')) ||
    voices.find(v => v.lang && v.lang.toLowerCase().startsWith('es-mx')) ||
    voices.find(v => v.lang && v.lang.toLowerCase().startsWith('es-us')) ||
    voices.find(v => v.lang && v.lang.toLowerCase().startsWith('es')) ||
    null
  );
}

function buildSpeechScript(data) {
  if (!data) return '';
  if (data.is_tech_waste === false) {
    return data.message || 'El objeto fotografiado no parece ser un desecho tecnológico o electrónico.';
  }

  const parts = [
    `Diagnóstico de EcoTech IA.`,
    `Objeto identificado: ${data.item_name || 'componente electrónico'}.`,
    `Categoría: ${data.category || 'desecho tecnológico general'}.`,
    `Estado: ${data.recyclability_status || 'reciclable'}.`
  ];

  if (Array.isArray(data.materials_recoverable) && data.materials_recoverable.length > 0) {
    parts.push(`Materiales recuperables: ${data.materials_recoverable.join(', ')}.`);
  }
  if (data.disposal_guide) {
    parts.push(`Cómo desecharlo: ${data.disposal_guide}`);
  }
  if (data.safety_warnings) {
    parts.push(`Precauciones: ${data.safety_warnings}`);
  }

  return parts.join(' ');
}

function speakCurrentResult(silentOnUnsupported = false) {
  if (!('speechSynthesis' in window)) {
    if (!silentOnUnsupported) alert('Tu navegador no soporta lectura en voz alta.');
    return;
  }

  const text = buildSpeechScript(lastRenderedData);
  if (!text) return;

  const startNow = () => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-CO';
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    const voice = getBestSpanishVoice();
    if (voice) utterance.voice = voice;

    utterance.onstart = () => setSpeakButtonState(true);
    utterance.onend = () => {
      currentUtterance = null;
      setSpeakButtonState(false);
    };
    utterance.onerror = () => {
      currentUtterance = null;
      setSpeakButtonState(false);
    };

    currentUtterance = utterance;
    setSpeakButtonState(true);
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
    window.speechSynthesis.speak(utterance);
  };

  if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
    window.speechSynthesis.cancel();
    setTimeout(startNow, 180);
  } else {
    startNow();
  }
}

function toggleSpeakResult() {
  if (!('speechSynthesis' in window)) {
    alert('Tu navegador no soporta lectura en voz alta.');
    return;
  }

  if (isSpeaking || window.speechSynthesis.speaking) {
    stopSpeaking();
    return;
  }

  speakCurrentResult(false);
}

// Redimensionar imagen para optimizar envío desde celular
async function compressImage(file, maxDimension = 1024, quality = 0.8) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxDimension) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          }
        } else {
          if (height > maxDimension) {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve({
          dataUrl,
          base64: dataUrl.split(',')[1],
          mimeType: 'image/jpeg'
        });
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

async function handleFileSelect(e) {
  const file = e.target.files?.[0];
  if (!file) return;

  try {
    const compressed = await compressImage(file);
    currentBase64 = compressed.base64;
    currentMimeType = compressed.mimeType;

    previewImage.src = compressed.dataUrl;
    previewContainer.classList.remove('hidden');
    placeholderUI.classList.add('hidden');
    btnAnalyze.classList.remove('hidden');

    resultsSection.classList.add('hidden');
  } catch (err) {
    console.error(err);
    alert('No se pudo procesar la imagen seleccionada.');
  }
}

function resetSelection() {
  currentBase64 = null;
  cameraInput.value = '';
  galleryInput.value = '';
  previewImage.src = '';
  previewContainer.classList.add('hidden');
  placeholderUI.classList.remove('hidden');
  btnAnalyze.classList.add('hidden');
}

function resetAll() {
  stopSpeaking();
  lastRenderedData = null;
  resetSelection();
  resultsSection.classList.add('hidden');
  uploadSection.classList.remove('hidden');
  if (iotSourceBadge) iotSourceBadge.classList.add('hidden');
  if (iotPhotoCard) iotPhotoCard.classList.add('hidden');
  if (iotCapturedImage) iotCapturedImage.src = '';
}

async function analyzeImage() {
  if (!currentBase64) return;

  stopSpeaking();
  if (autoSpeakIoT) primeSpeechSynthesis();
  uploadSection.classList.add('hidden');
  loadingSection.classList.remove('hidden');
  resultsSection.classList.add('hidden');

  try {
    const response = await fetch('/api/classify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: currentBase64,
        mimeType: currentMimeType
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Error al conectar con el servidor.');
    }

    renderResults(data, false);
  } catch (err) {
    console.error('Error:', err);
    alert('Error al analizar la imagen: ' + err.message);
    uploadSection.classList.remove('hidden');
  } finally {
    loadingSection.classList.add('hidden');
  }
}

function renderResults(data, fromIoT = false, iotMeta = null) {
  if (isSpeaking || ('speechSynthesis' in window && window.speechSynthesis.speaking)) {
    stopSpeaking();
  }
  lastRenderedData = data;

  resultsSection.classList.remove('hidden');
  if (fromIoT) {
    uploadSection.classList.add('hidden');
    loadingSection.classList.add('hidden');
  }
  if (iotSourceBadge) {
    iotSourceBadge.classList.toggle('hidden', !fromIoT);
  }

  // Mostrar u ocultar la foto real capturada por la ESP32-CAM
  if (iotPhotoCard && iotCapturedImage) {
    if (fromIoT && iotMeta && iotMeta.imageDataUrl) {
      iotCapturedImage.src = iotMeta.imageDataUrl;
      if (iotPhotoTimestamp) {
        const hora = new Date(iotMeta.timestamp || Date.now()).toLocaleTimeString('es-CO', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        });
        iotPhotoTimestamp.textContent = `${hora} • ${iotMeta.deviceId || 'EcoScan-01'}`;
      }
      iotPhotoCard.classList.remove('hidden');
    } else {
      iotPhotoCard.classList.add('hidden');
      iotCapturedImage.src = '';
    }
  }

  if (data.is_tech_waste === false) {
    notWasteAlert.classList.remove('hidden');
    notWasteMessage.textContent = data.message || 'El objeto fotografiado no parece ser un desecho tecnológico o electrónico.';
    resultCard.classList.add('hidden');
    if (autoSpeakIoT) {
      setTimeout(() => speakCurrentResult(true), 250);
    }
    return;
  }

  notWasteAlert.classList.add('hidden');
  resultCard.classList.remove('hidden');

  // Llenar textos principales
  resultCategory.textContent = data.category || 'Desecho Tecnológico General';
  resultName.textContent = data.item_name || 'Componente Electrónico';
  disposalGuide.textContent = data.disposal_guide || 'Entregar en punto limpio autorizado para RAEE.';
  safetyWarnings.textContent = data.safety_warnings || 'No manipular con herramientas abrasivas ni perforar.';
  envValue.textContent = data.environmental_value || 'Recupera metales escasos y previene contaminación de suelos y acuíferos.';

  // Badge de estado
  const status = data.recyclability_status || 'Reciclable';
  const color = data.status_color || 'green';
  statusBadge.textContent = status;

  if (color === 'green') {
    statusBadge.className = 'px-3 py-1 rounded-full text-xs font-bold shrink-0 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30';
  } else if (color === 'yellow') {
    statusBadge.className = 'px-3 py-1 rounded-full text-xs font-bold shrink-0 bg-amber-500/20 text-amber-300 border border-amber-500/30';
  } else {
    statusBadge.className = 'px-3 py-1 rounded-full text-xs font-bold shrink-0 bg-rose-500/20 text-rose-300 border border-rose-500/30';
  }

  // Lista de materiales aprovechables
  materialsList.innerHTML = '';
  if (Array.isArray(data.materials_recoverable) && data.materials_recoverable.length > 0) {
    data.materials_recoverable.forEach((mat) => {
      const span = document.createElement('span');
      span.className = 'text-[11px] px-2.5 py-0.5 rounded-lg bg-emerald-950/60 text-emerald-300 border border-emerald-800/40 font-medium';
      span.textContent = mat;
      materialsList.appendChild(span);
    });
  } else {
    materialsList.innerHTML = '<span class="text-xs text-slate-500">No especificado</span>';
  }

  // Lista de sustancias peligrosas
  hazardousList.innerHTML = '';
  if (Array.isArray(data.hazardous_materials) && data.hazardous_materials.length > 0) {
    data.hazardous_materials.forEach((haz) => {
      const span = document.createElement('span');
      span.className = 'text-[11px] px-2.5 py-0.5 rounded-lg bg-amber-950/60 text-amber-300 border border-amber-800/40 font-medium';
      span.textContent = haz;
      hazardousList.appendChild(span);
    });
  } else {
    hazardousList.innerHTML = '<span class="text-xs text-slate-500">Ninguno identificado</span>';
  }

  // Si está activo el Modo Presentación, leer automáticamente al llegar el resultado IoT
  if (autoSpeakIoT) {
    setTimeout(() => speakCurrentResult(true), 250);
  }
}

// ================= HEARTBEAT, SINCRONIZACIÓN Y DISPARO REMOTO (ECOSCAN) =================
function updateDevicePresenceUI(online, customMessage = null) {
  iotDeviceOnline = Boolean(online);

  if (iotStatusDot) {
    if (iotCapturePending) {
      iotStatusDot.className = 'w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping shrink-0';
    } else if (iotDeviceOnline) {
      iotStatusDot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] animate-pulse shrink-0';
    } else {
      iotStatusDot.className = 'w-2.5 h-2.5 rounded-full bg-rose-500/80 shrink-0';
    }
  }

  if (iotStatusText && !iotCapturePending) {
    if (customMessage) {
      iotStatusText.textContent = customMessage;
    } else if (iotDeviceOnline) {
      iotStatusText.textContent = 'En línea • ESP32-CAM conectada y lista para capturar';
    } else {
      iotStatusText.textContent = 'Desconectada • Enciende la ESP32-CAM y el Wi-Fi';
    }
  }
}

async function checkIoTHeartbeat() {
  try {
    const resp = await fetch('/api/iot-latest', { cache: 'no-store' });
    if (!resp.ok) return;
    const payload = await resp.json();
    if (!payload.connected) {
      updateDevicePresenceUI(false, 'Redis no conectado en Vercel');
      return;
    }
    updateDevicePresenceUI(payload.online);
  } catch (err) {
    console.error('Error verificando heartbeat IoT:', err);
  }
}

function saveIoTToHistory(record) {
  try {
    const d = record.result;
    if (!d || !d.is_tech_waste) return;
    const history = JSON.parse(localStorage.getItem('ecotech_history') || '[]');
    if (history.some(item => item.id === record.id)) return;

    history.unshift({
      id: record.id,
      date: new Date(record.timestamp || Date.now()).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }),
      name: '[IoT] ' + (d.item_name || 'Componente RAEE'),
      category: d.category || 'General',
      status: d.recyclability_status || 'Reciclable',
      statusColor: d.status_color || 'green',
      materials: (d.materials_recoverable || []).join(', '),
      disposal: d.disposal_guide || 'Punto limpio autorizado.',
      thumb: ''
    });
    if (history.length > 25) history.pop();
    localStorage.setItem('ecotech_history', JSON.stringify(history));
    if (typeof window.updateHistoryBadge === 'function') {
      window.updateHistoryBadge();
    }
  } catch (e) {
    console.error('Error guardando historial IoT:', e);
  }
}

function setTriggerButtonState(busy) {
  iotCapturePending = busy;
  if (!btnTriggerIoT) return;
  btnTriggerIoT.disabled = busy;
  if (busy) {
    btnTriggerIoT.textContent = '⏳ Esperando foto de EcoScan...';
    btnTriggerIoT.classList.add('opacity-70', 'cursor-wait');
  } else {
    btnTriggerIoT.textContent = '📸 Tomar foto con EcoScan IoT';
    btnTriggerIoT.classList.remove('opacity-70', 'cursor-wait');
  }
}

function clearPendingCapture() {
  if (iotCaptureTimeout) {
    clearTimeout(iotCaptureTimeout);
    iotCaptureTimeout = null;
  }
  setTriggerButtonState(false);
}

async function startIoTLiveMode() {
  if (iotLiveActive) return;
  iotLiveActive = true;
  lastSeenIoTId = null;

  if (btnToggleIoT) {
    btnToggleIoT.textContent = 'Detener';
    btnToggleIoT.className = 'px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 font-bold text-xs shrink-0 transition cursor-pointer';
  }

  await pollIoTLatest(true);
  iotPollTimer = setInterval(() => pollIoTLatest(false), 1800);
}

function stopIoTLiveMode() {
  iotLiveActive = false;
  clearPendingCapture();
  if (iotPollTimer) clearInterval(iotPollTimer);
  iotPollTimer = null;

  if (btnToggleIoT) {
    btnToggleIoT.textContent = 'Activar';
    btnToggleIoT.className = 'px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 font-bold text-xs shrink-0 transition cursor-pointer';
  }
  checkIoTHeartbeat();
}

async function toggleIoTLiveMode() {
  if (iotLiveActive) {
    stopIoTLiveMode();
  } else {
    await startIoTLiveMode();
  }
}

async function triggerIoTCapture() {
  if (iotCapturePending) return;

  try {
    stopSpeaking();
    if (autoSpeakIoT) primeSpeechSynthesis();

    // Asegurar que el modo en vivo esté activo y conocer el último ID previo antes de disparar
    if (!iotLiveActive) {
      await startIoTLiveMode();
    }

    setTriggerButtonState(true);
    updateDevicePresenceUI(iotDeviceOnline);
    if (iotStatusText) iotStatusText.textContent = 'Enviando orden a EcoScan (ESP32-CAM)...';

    uploadSection.classList.add('hidden');
    resultsSection.classList.add('hidden');
    loadingSection.classList.remove('hidden');

    const resp = await fetch('/api/iot-command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: 'EcoScan-01' })
    });

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'No se pudo enviar la orden al servidor.');
    }

    if (iotStatusText) iotStatusText.textContent = 'Orden enviada • Esperando foto de la ESP32-CAM...';

    // Tiempo máximo de espera si la ESP32-CAM está apagada o sin Wi-Fi
    iotCaptureTimeout = setTimeout(() => {
      if (!iotCapturePending) return;
      clearPendingCapture();
      loadingSection.classList.add('hidden');
      uploadSection.classList.remove('hidden');
      updateDevicePresenceUI(false, 'Sin respuesta de EcoScan • Verifica Wi-Fi y energía');
      if (typeof window.showToast === 'function') {
        window.showToast('⚠️ La ESP32-CAM no respondió a tiempo. Verifica energía y Wi-Fi.');
      } else {
        alert('La ESP32-CAM no respondió a tiempo. Verifica que esté encendida y conectada al Wi-Fi.');
      }
    }, 25000);
  } catch (err) {
    console.error('Error enviando orden IoT:', err);
    clearPendingCapture();
    loadingSection.classList.add('hidden');
    uploadSection.classList.remove('hidden');
    updateDevicePresenceUI(iotDeviceOnline, 'Error al enviar orden remota');
    alert('Error al activar EcoScan IoT: ' + err.message);
  }
}

async function pollIoTLatest(isInitial = false) {
  if (!iotLiveActive) return;
  try {
    const resp = await fetch('/api/iot-latest', { cache: 'no-store' });
    if (!resp.ok) return;
    const payload = await resp.json();

    if (!payload.connected) {
      updateDevicePresenceUI(false, 'Redis no conectado en Vercel');
      return;
    }

    const isOnline = Boolean(payload.online);
    const latest = payload.latest;

    if (!latest || !latest.id) {
      updateDevicePresenceUI(isOnline);
      return;
    }

    if (isInitial && lastSeenIoTId === null) {
      // Al activar, memorizamos el último ID previo para no abrir un escaneo viejo de golpe
      lastSeenIoTId = latest.id;
      const hora = new Date(latest.timestamp).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
      const msg = isOnline
        ? `En línea • Último escaneo: ${hora} (listo para capturar)`
        : `Desconectada • Último escaneo: ${hora}`;
      updateDevicePresenceUI(isOnline, msg);
      return;
    }

    if (latest.id !== lastSeenIoTId) {
      lastSeenIoTId = latest.id;
      clearPendingCapture();
      const hora = new Date(latest.timestamp).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      updateDevicePresenceUI(true, `En línea • Escaneo recibido (${hora})`);
      renderResults(latest.result, true, latest);
      saveIoTToHistory(latest);
      if (typeof window.showToast === 'function') {
        window.showToast('📡 ¡Nuevo diagnóstico recibido desde EcoScan IoT!');
      }
      return;
    }

    // Mantener el estado de presencia actualizado en cada ciclo
    updateDevicePresenceUI(isOnline);
  } catch (err) {
    console.error('Error polling IoT:', err);
  }
}