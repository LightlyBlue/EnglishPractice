const MAX_RECORDING_MS = 90_000;
const DB_NAME = "speaksprint-db";
const DB_VERSION = 1;
const RECORDING_STORE = "recordings";
const DEFAULT_TTS_VOICE = "alloy";
const REALTIME_VOICES = new Set(["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar"]);
const REALTIME_SAMPLE_RATE = 24_000;
const MAX_REALTIME_AUDIO_BYTES = 90 * REALTIME_SAMPLE_RATE * 2;
const MODEL_CATALOG_TTL = 300_000;
const SETTING_KEYS = {
  apiKey: "speaksprint-api-key",
  apiBaseUrl: "speaksprint-api-base-url",
  chatModel: "speaksprint-chat-model",
  transcribeModel: "speaksprint-transcribe-model",
  ttsModel: "speaksprint-tts-model",
  browserSpeech: "speaksprint-browser-speech",
  ttsVoice: "speaksprint-tts-voice",
  topic: "speaksprint-topic",
  level: "speaksprint-level",
};

const topicPresets = {
  travel: "旅行沟通：例如问路、订酒店、机场值机、解决行程问题。",
  interview: "英语面试：例如自我介绍、项目经历、优势与挑战。",
  daily: "日常闲聊：例如兴趣爱好、周末安排、朋友聚会、最近生活。",
  meeting: "工作会议：例如项目同步、提问、表达观点、推进任务。",
  study: "校园学习：例如课程讨论、作业交流、和老师或同学沟通。",
  custom: "",
};

const state = {
  apiKey: readSetting("apiKey"),
  apiBaseUrl: readSetting("apiBaseUrl"),
  chatModel: readSetting("chatModel"),
  transcribeModel: readSetting("transcribeModel"),
  ttsModel: readSetting("ttsModel"),
  browserSpeech: readSetting("browserSpeech") === "true",
  ttsVoice: readSetting("ttsVoice") || DEFAULT_TTS_VOICE,
  topic: readSetting("topic") || "travel",
  level: readSetting("level") || "intermediate",
  conversation: [],
  sessionActive: false,
  sessionFinished: false,
  pendingAction: "",
  connectionCheck: null,
  availableModelIds: null,
  officialModels: [],
  catalogReadAt: 0,
  catalogRefresh: null,
  mediaStream: null,
  audioContext: null,
  sourceNode: null,
  processorNode: null,
  pcmChunks: [],
  sampleRate: 16000,
  isRecording: false,
  isRecordingPaused: false,
  remainingRecordingMs: MAX_RECORDING_MS,
  speechRecognition: null,
  speechRecognitionSupported: false,
  liveTranscriptFinal: "",
  liveTranscriptInterim: "",
  currentBlob: null,
  currentBlobUrl: "",
  draftTranscript: "",
  draftAnalysis: null,
  speechRequest: null,
  currentUtterance: null,
  currentPlaybackUrl: "",
  currentPlaybackAudio: null,
  currentPlaybackMode: "",
  currentPlaybackMessageId: "",
  isPlaybackPaused: false,
  countdownInterval: null,
  countdownEndAt: 0,
  recordingIds: new Set(),
  practiceTopic: "",
  practiceLevel: "",
};

const els = {
  apiKey: document.querySelector("#apiKey"),
  apiBaseUrl: document.querySelector("#apiBaseUrl"),
  apiConfigForm: document.querySelector("#apiConfigForm"),
  checkApiBtn: document.querySelector("#checkApiBtn"),
  toggleApiKeyBtn: document.querySelector("#toggleApiKeyBtn"),
  availableModels: document.querySelector("#availableModels"),
  availableModelsLabel: document.querySelector("#availableModelsLabel"),
  availableModelList: document.querySelector("#availableModelList"),
  officialModelStatus: document.querySelector("#officialModelStatus"),
  connectionStatus: document.querySelector("#connectionStatus"),
  setupPrompt: document.querySelector("#setupPrompt"),
  setupBtn: document.querySelector("#setupBtn"),
  backToPracticeBtn: document.querySelector("#backToPracticeBtn"),
  topicPreset: document.querySelector("#topicPreset"),
  customTopicField: document.querySelector("#customTopicField"),
  customTopic: document.querySelector("#customTopic"),
  level: document.querySelector("#level"),
  chatModelPreset: document.querySelector("#chatModelPreset"),
  chatModel: document.querySelector("#chatModel"),
  transcribeModelPreset: document.querySelector("#transcribeModelPreset"),
  transcribeModel: document.querySelector("#transcribeModel"),
  ttsModelPreset: document.querySelector("#ttsModelPreset"),
  ttsModel: document.querySelector("#ttsModel"),
  ttsVoice: document.querySelector("#ttsVoice"),
  chatModelStatus: document.querySelector("#chatModelStatus"),
  transcribeModelStatus: document.querySelector("#transcribeModelStatus"),
  ttsModelStatus: document.querySelector("#ttsModelStatus"),
  practiceTab: document.querySelector("#practiceTab"),
  configTab: document.querySelector("#configTab"),
  practicePanel: document.querySelector("#practicePanel"),
  practicePanelSecondary: document.querySelector("#practicePanelSecondary"),
  configPanel: document.querySelector("#configPanel"),
  configPanelSecondary: document.querySelector("#configPanelSecondary"),
  startSessionBtn: document.querySelector("#startSessionBtn"),
  endSessionBtn: document.querySelector("#endSessionBtn"),
  sessionStatus: document.querySelector("#sessionStatus"),
  recordBtn: document.querySelector("#recordBtn"),
  stopRecordingBtn: document.querySelector("#stopRecordingBtn"),
  redoBtn: document.querySelector("#redoBtn"),
  sendBtn: document.querySelector("#sendBtn"),
  recordingStatus: document.querySelector("#recordingStatus"),
  latestReply: document.querySelector("#latestReply"),
  timerLabel: document.querySelector("#timerLabel"),
  recordIndicator: document.querySelector("#recordIndicator"),
  captionStatus: document.querySelector("#captionStatus"),
  liveTranscript: document.querySelector("#liveTranscript"),
  draftPlayer: document.querySelector("#draftPlayer"),
  chatLog: document.querySelector("#chatLog"),
  recordingsList: document.querySelector("#recordingsList"),
  recordingsStatus: document.querySelector("#recordingsStatus"),
  sessionBadge: document.querySelector("#sessionBadge"),
  messageTemplate: document.querySelector("#messageTemplate"),
  recordingTemplate: document.querySelector("#recordingTemplate"),
};

const modelControls = {
  chat: {
    stateKey: "chatModel", preset: els.chatModelPreset, input: els.chatModel,
    status: els.chatModelStatus, label: "对话",
  },
  transcribe: {
    stateKey: "transcribeModel", preset: els.transcribeModelPreset, input: els.transcribeModel,
    status: els.transcribeModelStatus, label: "转写",
  },
  tts: {
    stateKey: "ttsModel", preset: els.ttsModelPreset, input: els.ttsModel,
    status: els.ttsModelStatus, label: "朗读",
  },
};

bootstrap();

function bootstrap() {
  initSpeechRecognitionSupport();
  els.apiKey.value = state.apiKey;
  els.apiBaseUrl.value = state.apiBaseUrl;
  Object.values(modelControls).forEach(hydrateModelControl);
  refreshSpeechVoices();
  if (Object.hasOwn(topicPresets, state.topic)) {
    els.topicPreset.value = state.topic;
  }
  if (["beginner", "intermediate", "advanced"].includes(state.level)) {
    els.level.value = state.level;
  }
  updateTopicField();
  bindEvents();
  updateSetupPrompt();
  renderChat();
  resetTimer();
  resetLiveTranscript();
  refreshModelStatuses();
  renderPracticeControls();
  loadRecordingHistory();
}

function bindEvents() {
  els.practiceTab.addEventListener("click", () => showSidebarPanel("practice"));
  els.configTab.addEventListener("click", () => showSidebarPanel("config"));
  els.setupBtn.addEventListener("click", openApiSettings);
  els.backToPracticeBtn.addEventListener("click", () => {
    showSidebarPanel("practice");
    els.startSessionBtn.focus();
  });
  els.apiConfigForm.addEventListener("submit", checkApiConnection);
  els.configPanelSecondary.addEventListener("toggle", () => {
    if (els.configPanelSecondary.open && !els.configPanelSecondary.hidden) {
      refreshOfficialModels();
    }
  });
  els.apiKey.addEventListener("input", onConnectionInput);
  els.apiBaseUrl.addEventListener("input", onConnectionInput);
  els.toggleApiKeyBtn.addEventListener("click", toggleApiKeyVisibility);
  els.topicPreset.addEventListener("change", () => {
    updateTopicField();
    if (!els.customTopicField.hidden) {
      els.customTopic.focus();
    } else {
      persistField("topic", els.topicPreset.value);
    }
  });
  els.level.addEventListener("change", () => persistField("level", els.level.value));
  Object.entries(modelControls).forEach(([kind, control]) => {
    control.preset.addEventListener("change", () => updateModelControl(kind));
    control.input.addEventListener("change", () => persistResolvedModel(kind));
  });
  els.ttsVoice.addEventListener("change", () => {
    persistField("ttsVoice", els.ttsVoice.value);
    refreshModelStatus("tts");
  });
  els.startSessionBtn.addEventListener("click", startSession);
  els.endSessionBtn.addEventListener("click", endSessionWithReview);
  els.recordBtn.addEventListener("click", startRecording);
  els.stopRecordingBtn.addEventListener("click", stopRecording);
  els.redoBtn.addEventListener("click", redoRecording);
  els.sendBtn.addEventListener("click", sendCurrentRecording);
}

function showSidebarPanel(panel) {
  const isPractice = panel === "practice";
  els.practicePanel.hidden = !isPractice;
  els.practicePanelSecondary.hidden = !isPractice;
  els.configPanel.hidden = isPractice;
  els.configPanelSecondary.hidden = isPractice;
  els.practiceTab.setAttribute("aria-pressed", String(isPractice));
  els.configTab.setAttribute("aria-pressed", String(!isPractice));
  if (isPractice) {
    setApiKeyVisibility(false);
  } else {
    refreshOfficialModels();
  }
}

function openApiSettings() {
  showSidebarPanel("config");
  const field = normalizeBaseUrl(els.apiBaseUrl.value) ? els.apiKey : els.apiBaseUrl;
  field.focus();
}

function toggleApiKeyVisibility() {
  setApiKeyVisibility(els.apiKey.type === "password");
}

function setApiKeyVisibility(visible) {
  els.apiKey.type = visible ? "text" : "password";
  els.toggleApiKeyBtn.textContent = visible ? "隐藏" : "显示";
  els.toggleApiKeyBtn.setAttribute("aria-pressed", String(visible));
}

function updateSetupPrompt() {
  els.setupPrompt.hidden = Boolean(els.apiKey.value.trim() && normalizeBaseUrl(els.apiBaseUrl.value));
}

function onConnectionInput() {
  state.connectionCheck?.abort();
  state.availableModelIds = null;
  els.availableModels.hidden = true;
  els.apiBaseUrl.removeAttribute("aria-invalid");
  els.apiKey.removeAttribute("aria-invalid");
  setStatus(els.connectionStatus, "");
  updateSetupPrompt();
  renderOfficialChoices();
  refreshModelStatuses();
}

function hydrateModelControl({ stateKey, preset, input }) {
  const model = state[stateKey];
  const isPreset = model !== "custom" && Array.from(preset.options).some((option) => option.value === model);
  preset.value = isPreset ? model : "custom";
  input.value = model;
  input.hidden = isPreset;
}

function updateModelControl(kind) {
  const { preset, input } = modelControls[kind];
  if (kind === "tts") {
    persistField("browserSpeech", preset.value === "");
  }
  input.hidden = preset.value !== "custom";
  if (input.hidden) {
    input.value = preset.value;
  } else {
    input.focus();
  }
  persistResolvedModel(kind);
}

function persistResolvedModel(kind) {
  const { preset, input, stateKey } = modelControls[kind];
  const value = (preset.value === "custom" ? input.value : preset.value).trim();
  if (!value && (kind !== "tts" || preset.value === "custom")) {
    return false;
  }
  if (state[stateKey] !== value) {
    persistField(stateKey, value);
    refreshModelStatus(kind);
    if (kind === "tts") {
      refreshSpeechVoices();
    }
  }
  return true;
}

function readSetting(field) {
  try {
    return localStorage.getItem(SETTING_KEYS[field]) || "";
  } catch {
    return "";
  }
}

function initSpeechRecognitionSupport() {
  const RecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition;
  state.speechRecognitionSupported = Boolean(RecognitionClass);
  if (!state.speechRecognitionSupported) {
    setCaptionStatus("当前浏览器不支持实时识别");
  }
}

function persistField(field, value) {
  state[field] = value;
  try {
    localStorage.setItem(SETTING_KEYS[field], String(value));
  } catch {
    // Practice can continue with the in-memory settings.
  }
}

function updateTopicField() {
  els.customTopicField.hidden = els.topicPreset.value !== "custom";
}

function setStatus(element, message, tone = "") {
  element.dataset.tone = tone;
  element.textContent = message;
}

function readApiSettings() {
  const apiBaseUrl = normalizeBaseUrl(els.apiBaseUrl.value);
  const apiKey = els.apiKey.value.trim();
  if (apiBaseUrl && apiKey) {
    return { apiBaseUrl, apiKey };
  }
  const field = apiBaseUrl ? els.apiKey : els.apiBaseUrl;
  const message = apiBaseUrl
    ? "请粘贴你的 API 密钥。"
    : "请填写完整的 API 地址，例如 https://api.openai.com/v1。";
  showSidebarPanel("config");
  field.setAttribute("aria-invalid", "true");
  setStatus(els.connectionStatus, message, "error");
  field.focus();
  return null;
}

function applyApiSettings({ apiBaseUrl, apiKey }) {
  els.apiBaseUrl.value = apiBaseUrl;
  if (state.apiBaseUrl !== apiBaseUrl || state.apiKey !== apiKey) {
    persistField("apiBaseUrl", apiBaseUrl);
    persistField("apiKey", apiKey);
    state.availableModelIds = null;
    els.availableModels.hidden = true;
    renderOfficialChoices();
    refreshModelStatuses();
  }
  updateSetupPrompt();
}

async function checkApiConnection(event) {
  event.preventDefault();
  if (state.connectionCheck) {
    return;
  }
  if (state.pendingAction) {
    setStatus(els.connectionStatus, "当前练习正在处理请求，请稍后再检测。");
    return;
  }
  const settings = readApiSettings();
  if (!settings) {
    return;
  }
  applyApiSettings(settings);
  const controller = new AbortController();
  state.connectionCheck = controller;
  setBusy(els.checkApiBtn, true, "检测中…");
  setStatus(els.connectionStatus, "正在读取网关开放的模型…");
  renderPracticeControls();
  const catalog = refreshOfficialModels();

  try {
    const data = await requestApi("/models", { signal: controller.signal, timeout: 15_000 });
    await catalog;
    if (controller.signal.aborted) {
      return;
    }
    if (!Array.isArray(data?.data)) {
      throw new Error("网关未返回可读取的模型列表。你可以在下方手动填写模型。");
    }
    showAvailableModels(data.data);
  } catch (error) {
    if (!controller.signal.aborted) {
      const message = [404, 405, 501].includes(error.status)
        ? "网关未提供模型列表。可在下方填写模型，再返回练习试用。"
        : error.message;
      setStatus(els.connectionStatus, message, "error");
    }
  } finally {
    state.connectionCheck = null;
    setBusy(els.checkApiBtn, false, "检测连接");
    renderPracticeControls();
  }
}

function showAvailableModels(models) {
  const ids = [...new Set(models.map((model) => model?.id).filter((id) => typeof id === "string" && id))];
  state.availableModelIds = new Set(ids);
  const entries = ids.sort().map((id) => {
    const item = document.createElement("li");
    item.textContent = id;
    return item;
  });
  els.availableModelList.replaceChildren(...entries);
  els.availableModels.hidden = entries.length === 0;
  els.availableModelsLabel.textContent = `查看网关返回的模型（${ids.length}）`;
  renderOfficialChoices(true);
  const missing = ["chat", "transcribe"].filter((kind) => !state.availableModelIds.has(state[modelControls[kind].stateKey]));
  refreshModelStatuses();
  if (missing.length) {
    els.configPanelSecondary.open = true;
    const labels = missing.map((kind) => modelControls[kind].label).join("、");
    setStatus(els.connectionStatus, `已连接。请在下方选择${labels}模型，也可复制网关返回的模型名手动填写。`);
  } else {
    setStatus(els.connectionStatus, "已连接，可以返回练习。", "success");
  }
}

function refreshOfficialModels() {
  if (!state.catalogRefresh && Date.now() - state.catalogReadAt >= MODEL_CATALOG_TTL) {
    state.catalogRefresh = syncOfficialModels().finally(() => {
      state.catalogRefresh = null;
    });
  }
  return state.catalogRefresh;
}

async function syncOfficialModels() {
  setStatus(els.officialModelStatus, "正在同步 OpenAI 官方模型…");
  try {
    const first = await loadCatalogPage(0);
    const otherPages = Array.from({ length: first.pages - 1 }, (_, index) => loadCatalogPage(index + 1));
    const results = await Promise.allSettled(otherPages);
    const pages = [first, ...results.flatMap((result) => result.status === "fulfilled" ? [result.value] : [])];
    state.officialModels = pages.flatMap((page) => page.entries);
    const complete = pages.length === first.pages && pages.every((page) => page.complete);
    state.catalogReadAt = complete ? Math.min(...pages.map((page) => page.checkedAt)) : Date.now() - MODEL_CATALOG_TTL + 30_000;
    setStatus(
      els.officialModelStatus,
      complete ? "已同步 OpenAI 官方模型。" : "官方目录暂未完整加载，已显示可核实的模型。",
      complete ? "success" : "",
    );
  } catch {
    state.officialModels = [];
    state.catalogReadAt = Date.now() - MODEL_CATALOG_TTL + 30_000;
    setStatus(els.officialModelStatus, "暂时无法同步官方模型，可手动填写网关提供的模型名称。", "error");
  }
  renderOfficialChoices();
}

async function loadCatalogPage(page) {
  const response = await fetch(`/api/official-models?page=${page}`, {
    credentials: "omit",
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) {
    throw new Error("Catalog unavailable");
  }
  const result = await response.json();
  if (!Array.isArray(result.entries) || !Number.isInteger(result.pages) || result.pages < 1 || !Number.isFinite(result.checkedAt)) {
    throw new Error("Catalog format changed");
  }
  return result;
}

function renderOfficialChoices(autoSelect = false) {
  for (const [kind, control] of Object.entries(modelControls)) {
    const current = state[control.stateKey];
    const eligible = new Map();
    for (const model of state.officialModels) {
      const available = !state.availableModelIds || state.availableModelIds.has(model.id);
      if (available && (model.kinds.includes(kind) || (kind === "tts" && model.kinds.includes("realtimeSpeech")))) {
        eligible.set(model.id, model);
      }
    }
    const sorted = [...eligible.values()].sort((a, b) => modelPriority(a) - modelPriority(b));
    const placeholder = kind === "tts" ? "使用浏览器朗读" : `选择${control.label}模型`;
    const options = sorted.map(({ id, kinds, deprecated, shutdown }) => {
      let label = kind === "tts" && kinds.includes("realtimeSpeech") ? `${id}（Realtime）` : id;
      if (deprecated) {
        label += shutdown ? `（${shutdown} 停用）` : "（已公告停用）";
      }
      return new Option(label, id);
    });
    control.preset.replaceChildren(new Option(placeholder, ""), ...options, new Option("手动输入模型名", "custom"));
    if (autoSelect && !(kind === "tts" && state.browserSpeech) && !eligible.has(current) && sorted.length) {
      persistField(control.stateKey, sorted[0].id);
    }
    hydrateModelControl(control);
  }
  refreshSpeechVoices();
}

function usesRealtimeSpeech(modelId) {
  const official = state.officialModels.find((model) => model.id === modelId);
  if (official) {
    return official.kinds.includes("realtimeSpeech");
  }
  // Saved model IDs still work before the official catalog finishes loading.
  return /^gpt-realtime(?:$|-(?:\d|mini(?:-|$)|preview(?:-|$)))/.test(modelId);
}

function refreshSpeechVoices() {
  const realtime = usesRealtimeSpeech(state.ttsModel);
  for (const option of els.ttsVoice.options) {
    option.disabled = realtime && !REALTIME_VOICES.has(option.value);
    option.hidden = option.disabled;
  }
  els.ttsVoice.disabled = !state.ttsModel;
  els.ttsVoice.value = realtime && !REALTIME_VOICES.has(state.ttsVoice) ? DEFAULT_TTS_VOICE : state.ttsVoice;
}

function modelPriority(model) {
  const lightweight = /(?:^|[-.])(?:mini|luna)(?:-|$)/.test(model.id);
  const snapshot = /-\d{4}-\d{2}-\d{2}$/.test(model.id);
  return (model.deprecated ? 4 : 0) + (snapshot ? 2 : 0) + (lightweight ? 0 : 1);
}

async function startSession() {
  if (state.pendingAction || state.connectionCheck) {
    return;
  }
  const settings = readApiSettings();
  if (!settings) {
    return;
  }
  for (const kind of Object.keys(modelControls)) {
    if (!persistResolvedModel(kind)) {
      const control = modelControls[kind];
      showSidebarPanel("config");
      els.configPanelSecondary.open = true;
      setStatus(els.connectionStatus, `请填写${control.label}模型名称。`, "error");
      control.input.focus();
      return;
    }
  }
  const topic = els.topicPreset.value === "custom"
    ? els.customTopic.value.trim()
    : topicPresets[els.topicPreset.value];
  if (!topic) {
    setStatus(els.sessionStatus, "请输入想练习的主题。", "error");
    els.customTopic.focus();
    return;
  }

  applyApiSettings(settings);
  resetSession(topic, els.level.value);
  state.pendingAction = "opening";
  setStatus(els.sessionStatus, "正在请 AI 用英语开场…");
  renderPracticeControls();
  try {
    const opener = await createOpeningMessage(state.practiceTopic, state.practiceLevel);
    state.sessionActive = true;
    const message = appendMessage("assistant", opener);
    playAssistantSpeech(opener, message.id);
    setStatus(els.sessionStatus, "AI 已开场。你可以录音回复。", "success");
    readyToRecord();
  } catch (error) {
    setStatus(els.sessionStatus, error.message, "error");
    setStatus(els.recordingStatus, "连接成功并开始练习后即可录音。");
    if ([401, 403].includes(error.status)) {
      showSidebarPanel("config");
      setStatus(els.connectionStatus, error.message, "error");
      els.checkApiBtn.focus();
    }
  } finally {
    state.pendingAction = "";
    renderPracticeControls();
  }
}

async function endSessionWithReview() {
  if (!state.sessionActive || state.pendingAction || state.connectionCheck || isCapturing()) {
    return;
  }
  state.pendingAction = "review";
  renderPracticeControls();
  setStatus(els.sessionStatus, "正在生成本轮总结…");
  try {
    const review = await createSessionReview();
    finishSession(review);
  } catch (error) {
    setStatus(els.sessionStatus, `总结未生成。${error.message}`, "error");
  } finally {
    state.pendingAction = "";
    renderPracticeControls();
  }
}

function finishSession(review) {
  if (review) {
    const message = appendMessage("assistant", review);
    playAssistantSpeech(review, message.id);
  }
  state.sessionActive = false;
  state.sessionFinished = true;
  els.latestReply.hidden = true;
  setStatus(els.sessionStatus, review ? "本轮总结已生成。" : "本轮练习已结束。", "success");
  setRecordState("练习已结束", "idle");
  setStatus(
    els.recordingStatus,
    state.currentBlob ? "尚未发送的录音仍可在下方回听。" : "开始新一轮练习后即可录音。",
  );
}

function resetSession(topic, level) {
  state.sessionActive = false;
  state.sessionFinished = false;
  state.practiceTopic = topic;
  state.practiceLevel = level;
  stopCurrentPlayback();
  discardRecording();
  state.conversation = [];
  els.latestReply.hidden = true;
  renderChat();
  setRecordState("等待开始", "idle");
  setStatus(els.recordingStatus, "AI 开场后即可录音。");
}

function renderPracticeControls() {
  const busy = Boolean(state.pendingAction || state.connectionCheck);
  const capturing = isCapturing();
  const draft = Boolean(state.currentBlob);
  const unavailable = busy || !state.sessionActive;
  const badge = state.sessionActive ? "练习中" : state.sessionFinished ? "已结束" : "未开始";
  els.sessionBadge.textContent = state.pendingAction === "opening" ? "准备中" : badge;
  els.sessionBadge.className = `status-pill ${state.sessionActive ? "success" : "idle"}`;

  els.startSessionBtn.disabled = busy || capturing || (state.sessionActive && draft);
  els.startSessionBtn.textContent = state.pendingAction === "opening"
    ? "等待 AI 开场…"
    : state.sessionActive ? "开启新一轮" : "开始练习";
  els.endSessionBtn.disabled = unavailable || capturing;
  els.endSessionBtn.textContent = state.pendingAction === "review" ? "总结中…" : "结束并总结";

  els.recordBtn.disabled = unavailable || draft;
  els.recordBtn.textContent = state.isRecording
    ? "暂停录音"
    : state.isRecordingPaused ? "继续录音" : "开始录音";
  els.stopRecordingBtn.disabled = unavailable || !capturing;
  els.redoBtn.disabled = unavailable || !(capturing || draft);
  els.sendBtn.disabled = unavailable || !(capturing || draft);
  els.sendBtn.textContent = capturing ? "结束并发送" : "发送录音";
}

function isCapturing() {
  return state.isRecording || state.isRecordingPaused;
}

async function startRecording() {
  if (!state.sessionActive || state.pendingAction || state.connectionCheck || state.currentBlob) {
    return;
  }
  if (state.isRecording) {
    pauseRecording();
    return;
  }
  if (state.isRecordingPaused) {
    resumeRecording();
    return;
  }

  state.pendingAction = "microphone";
  renderPracticeControls();
  stopCurrentPlayback();
  setStatus(els.recordingStatus, "请允许浏览器使用麦克风。");
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus(els.recordingStatus, "当前浏览器无法访问麦克风，请换用支持录音的浏览器。", "error");
      return;
    }
    state.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.pcmChunks = [];
    state.remainingRecordingMs = MAX_RECORDING_MS;
    resetLiveTranscript();
    await setupWavRecorder();
    resumeRecording();
  } catch (error) {
    releaseMicrophone();
    const message = ["NotAllowedError", "PermissionDeniedError"].includes(error.name)
      ? "麦克风权限未开启。请在浏览器站点设置中允许后重试。"
      : error.name === "NotFoundError"
        ? "没有找到麦克风。请连接设备后重试。"
        : "无法打开麦克风。请检查设备是否可用，然后重试。";
    setStatus(els.recordingStatus, message, "error");
  } finally {
    state.pendingAction = "";
    renderPracticeControls();
  }
}

function stopRecording() {
  if (isCapturing()) {
    finalizeRecording();
  }
}

function redoRecording() {
  if (!state.sessionActive || state.pendingAction || state.connectionCheck) {
    return;
  }
  discardRecording();
  return startRecording();
}

function discardRecording() {
  releaseMicrophone();
  state.pcmChunks = [];
  state.remainingRecordingMs = MAX_RECORDING_MS;
  clearDraftPlayer();
  resetTimer();
  resetLiveTranscript();
}

function releaseMicrophone() {
  state.isRecording = false;
  state.isRecordingPaused = false;
  clearInterval(state.countdownInterval);
  state.countdownInterval = null;
  stopLiveSpeechRecognition();
  teardownAudioNodes();
  state.mediaStream?.getTracks().forEach((track) => track.stop());
  state.mediaStream = null;
}

function pauseRecording() {
  state.remainingRecordingMs = Math.max(0, state.countdownEndAt - Date.now());
  state.isRecording = false;
  state.isRecordingPaused = true;
  stopLiveSpeechRecognition();
  clearInterval(state.countdownInterval);
  state.countdownInterval = null;
  setRecordState("录音已暂停", "idle");
  setStatus(els.recordingStatus, "可以继续录音，或结束后回听。");
  renderPracticeControls();
}

function resumeRecording() {
  state.isRecording = true;
  state.isRecordingPaused = false;
  startLiveSpeechRecognition();
  state.countdownEndAt = Date.now() + state.remainingRecordingMs;
  state.countdownInterval = window.setInterval(updateCountdown, 250);
  setRecordState("录音中", "recording");
  setStatus(els.recordingStatus, "说完后可结束录音，也可以直接发送。");
  updateCountdown();
  renderPracticeControls();
}

function finalizeRecording() {
  releaseMicrophone();
  const samples = state.pcmChunks.reduce((total, chunk) => total + chunk.length, 0);
  if (samples === 0) {
    readyToRecord();
    setStatus(els.recordingStatus, "没有采集到音频，请再录一次。", "error");
    renderPracticeControls();
    return;
  }

  state.currentBlob = encodeWavFromPcm(state.pcmChunks, state.sampleRate);
  state.pcmChunks = [];
  state.currentBlobUrl = URL.createObjectURL(state.currentBlob);
  els.draftPlayer.src = state.currentBlobUrl;
  els.draftPlayer.hidden = false;
  els.timerLabel.textContent = `${Math.max(1, Math.round(samples / state.sampleRate))} 秒`;
  setRecordState("录音已完成", "success");
  setStatus(els.recordingStatus, "可以先回听，再发送录音获取反馈。");
  renderPracticeControls();
}

function updateCountdown() {
  const remaining = Math.max(0, state.countdownEndAt - Date.now());
  els.timerLabel.textContent = `${Math.ceil(remaining / 1000)} 秒`;
  if (remaining <= 0) {
    stopRecording();
  }
}

function resetTimer() {
  els.timerLabel.textContent = `${MAX_RECORDING_MS / 1000} 秒`;
}

async function sendCurrentRecording() {
  if (!state.sessionActive || state.pendingAction || state.connectionCheck) {
    return;
  }
  if (isCapturing() && !state.pcmChunks.length) {
    setStatus(els.recordingStatus, "录音还太短。请先说一小段再发送。", "error");
    return;
  }
  if (isCapturing()) {
    finalizeRecording();
  }
  if (!state.currentBlob) {
    return;
  }

  state.pendingAction = "sending";
  renderPracticeControls();
  try {
    if (!state.draftTranscript) {
      setStatus(els.recordingStatus, "正在转写录音…");
      state.draftTranscript = await transcribeAudio(state.currentBlob);
      state.liveTranscriptFinal = state.draftTranscript;
      state.liveTranscriptInterim = "";
      renderLiveTranscript();
      setCaptionStatus("已完成转写");
    }
    if (!state.draftAnalysis) {
      setStatus(els.recordingStatus, "正在生成对话回复和口语反馈…");
      state.draftAnalysis = await analyzeTurn(state.draftTranscript);
    }
    const analysis = state.draftAnalysis;
    const recording = await saveRecording({
      createdAt: new Date().toISOString(),
      transcript: state.draftTranscript,
      blob: state.currentBlob,
      scores: analysis.scores,
      feedback: analysis.feedback,
      correction: analysis.correction,
      polished: analysis.polished,
    });

    appendMessage("user", recording.transcript, recording.blob);
    renderRecording(recording);
    clearDraftPlayer();
    const reply = appendMessage("assistant", analysis.assistantReply);
    if (analysis.shouldEnd) {
      if (!analysis.sessionReview) {
        playAssistantSpeech(reply.text, reply.id);
      }
      finishSession(analysis.sessionReview);
    } else {
      playAssistantSpeech(reply.text, reply.id);
      readyToRecord("反馈已保存。你可以录制下一句。");
    }
  } catch (error) {
    setStatus(els.recordingStatus, `${error.message} 录音草稿已保留，可以重试。`, "error");
  } finally {
    state.pendingAction = "";
    renderPracticeControls();
  }
}

function readyToRecord(message = "点击开始录音，用英语回复 AI。") {
  resetTimer();
  setRecordState("可开始录音", "success");
  setStatus(els.recordingStatus, message);
}

function setRecordState(text, status) {
  els.recordIndicator.textContent = text;
  els.recordIndicator.className = `status-pill ${status}`;
}

function clearDraftPlayer() {
  if (state.currentBlobUrl) {
    URL.revokeObjectURL(state.currentBlobUrl);
  }
  state.currentBlob = null;
  state.currentBlobUrl = "";
  state.draftTranscript = "";
  state.draftAnalysis = null;
  els.draftPlayer.pause();
  els.draftPlayer.removeAttribute("src");
  els.draftPlayer.hidden = true;
}

function resetLiveTranscript() {
  state.liveTranscriptFinal = "";
  state.liveTranscriptInterim = "";
  els.liveTranscript.textContent = state.speechRecognitionSupported
    ? "录音时会在这里显示字幕。"
    : "发送后会在这里显示转写结果。";
  els.liveTranscript.classList.add("empty");
  setCaptionStatus(
    state.speechRecognitionSupported ? "待命中" : "当前浏览器不支持实时识别",
  );
}

function renderLiveTranscript() {
  const combined = [state.liveTranscriptFinal.trim(), state.liveTranscriptInterim.trim()]
    .filter(Boolean)
    .join(" ");

  if (!combined) {
    els.liveTranscript.textContent = "正在听你说话...";
    els.liveTranscript.classList.remove("empty");
    return;
  }

  els.liveTranscript.textContent = combined;
  els.liveTranscript.classList.remove("empty");
}

function setCaptionStatus(text) {
  els.captionStatus.textContent = text;
}

function refreshModelStatuses() {
  Object.keys(modelControls).forEach(refreshModelStatus);
}

function refreshModelStatus(kind) {
  if (kind === "tts" && !state.ttsModel) {
    updateModelStatus(kind, "pending", "浏览器朗读");
  } else if (!state.availableModelIds) {
    updateModelStatus(kind, "pending", "未验证");
  } else if (state.availableModelIds.has(state[modelControls[kind].stateKey])) {
    updateModelStatus(kind, "available", "已列出");
  } else {
    updateModelStatus(kind, "pending", "未列出");
  }
}

function updateModelStatus(kind, status, label) {
  const element = modelControls[kind].status;
  element.textContent = label;
  element.className = `mini-status ${status}`;
}

function appendMessage(role, text, recordingBlob = null) {
  const message = {
    id: createMessageId(role),
    role,
    text,
    followUps: [],
    recordingBlob,
    composer: null,
  };
  state.conversation.push(message);
  if (role === "assistant" && state.sessionActive) {
    els.latestReply.textContent = text;
    els.latestReply.hidden = false;
  }
  renderChat();
  return message;
}

function createMessageId(role) {
  const randomPart =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${role}-${Date.now()}-${randomPart}`;
}

function appendSystemNotice(text) {
  const node = document.createElement("p");
  node.className = "system-note";
  node.textContent = text;
  els.chatLog.appendChild(node);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

function renderChat() {
  els.chatLog.innerHTML = "";
  if (!state.conversation.length) {
    const empty = document.createElement("p");
    empty.className = "chat-empty";
    empty.textContent = "开始练习后，AI 会先发起对话。";
    els.chatLog.appendChild(empty);
    return;
  }

  state.conversation.forEach((item, index) => {
    const fragment = els.messageTemplate.content.cloneNode(true);
    const card = fragment.querySelector(".message");
    card.classList.add(item.role);
    if (item.id && item.id === state.currentPlaybackMessageId) {
      card.classList.add("playing");
    }
    const meta = fragment.querySelector(".message-meta");
    meta.textContent = item.role === "assistant" ? `AI · 第 ${index + 1} 句` : `你 · 第 ${index + 1} 句`;
    const body = fragment.querySelector(".message-body");
    body.textContent = item.text;

    const actionRow = document.createElement("div");
    actionRow.className = "message-action-row";

    const askButton = document.createElement("button");
    askButton.type = "button";
    askButton.className = "ghost-btn message-replay-btn";
    askButton.textContent = "继续追问";
    askButton.addEventListener("click", () => openMessageComposer(item.id, null));
    actionRow.appendChild(askButton);

    const replayButton = document.createElement("button");
    replayButton.type = "button";
    replayButton.className = "ghost-btn message-replay-btn";
    replayButton.textContent = "重播";
    replayButton.addEventListener("click", () => replayMessage(item));

    const pauseButton = document.createElement("button");
    pauseButton.type = "button";
    pauseButton.className = "ghost-btn message-replay-btn";
    pauseButton.textContent =
      item.id === state.currentPlaybackMessageId && state.isPlaybackPaused ? "继续" : "暂停";
    pauseButton.disabled = item.id !== state.currentPlaybackMessageId || !state.currentPlaybackMode;
    pauseButton.addEventListener("click", () => togglePlaybackPause());

    const stopButton = document.createElement("button");
    stopButton.type = "button";
    stopButton.className = "ghost-btn message-replay-btn";
    stopButton.textContent = "停止";
    stopButton.disabled = item.id !== state.currentPlaybackMessageId || !(state.currentPlaybackMode || state.speechRequest);
    stopButton.addEventListener("click", () => stopCurrentPlayback());

    actionRow.prepend(replayButton, pauseButton, stopButton);
    card.appendChild(actionRow);
    if (item.followUps?.length) {
      card.appendChild(
        renderFollowUpTree(item.followUps, {
          onAsk: async (thread, turn) => openMessageComposer(item.id, `${thread.id}:${turn.id}`),
        }),
      );
    }
    if (item.composer) {
      card.appendChild(
        renderInlineComposer({
          value: item.composer.draft,
          onInput: (value) => updateMessageComposerDraft(item.id, value),
          onCancel: () => closeMessageComposer(item.id),
          onSubmit: () => submitMessageFollowUp(item.id),
        }),
      );
    }
    els.chatLog.appendChild(fragment);
  });

  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

async function loadRecordingHistory() {
  try {
    const recordings = await recordingTransaction("readonly", (store) => store.getAll());
    recordings.forEach(renderRecording);
  } catch {
    setStatus(els.recordingsStatus, "无法读取这台浏览器保存的录音。", "error");
  }
}

function renderRecording(recording) {
  if (state.recordingIds.has(recording.id)) {
    return;
  }
  state.recordingIds.add(recording.id);
  if (els.recordingsList.classList.contains("empty-state")) {
    els.recordingsList.replaceChildren();
    els.recordingsList.classList.remove("empty-state");
  }

  const fragment = els.recordingTemplate.content.cloneNode(true);
  const card = fragment.querySelector(".recording-item");
  const details = fragment.querySelector(".recording-details");
  const feedbackStack = fragment.querySelector(".feedback-stack");
  const title = fragment.querySelector("h3");
  const collapseBtn = fragment.querySelector(".collapse-btn");
  const player = fragment.querySelector(".saved-recording-player");

  const recordedAt = new Date(recording.createdAt);
  title.textContent = Number.isNaN(recordedAt.getTime())
    ? "练习录音"
    : recordedAt.toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" });
  const score = fragment.querySelector(".recording-score");
  score.hidden = !Number.isFinite(recording.scores?.overall);
  score.textContent = `总分 ${recording.scores?.overall} / 10`;
  player.hidden = !(recording.blob instanceof Blob);
  fragment.querySelector(".recording-transcript").textContent = recording.transcript;
  attachFeedback(feedbackStack, recording);
  collapseBtn.addEventListener("click", () => {
    const expanded = details.classList.toggle("hidden") === false;
    collapseBtn.textContent = expanded ? "收起详情" : "回听与反馈";
    collapseBtn.setAttribute("aria-expanded", String(expanded));
    if (expanded && !player.hidden) {
      player.src = URL.createObjectURL(recording.blob);
    } else if (player.hasAttribute("src")) {
      player.pause();
      URL.revokeObjectURL(player.src);
      player.removeAttribute("src");
    }
  });

  els.recordingsList.prepend(card);
}

function attachFeedback(container, recording) {
  const scores = recording.scores || {};
  const feedback = recording.feedback || {};
  const blocks = [
    {
      key: "scores",
      title: "评分",
      content: `发音：${scores.pronunciation ?? "—"}/10 | 语法：${scores.grammar ?? "—"}/10 | 地道：${scores.naturalness ?? "—"}/10 | 总分：${scores.overall ?? "—"}/10`,
      followUps: [],
      composer: null,
    },
    {
      key: "feedback",
      title: "AI 点评",
      content: `发音：${feedback.pronunciation ?? "—"}\n语法：${feedback.grammar ?? "—"}\n地道：${feedback.naturalness ?? "—"}`,
      followUps: [],
      composer: null,
    },
    {
      key: "correction",
      title: "AI 纠错",
      content: recording.correction || "",
      followUps: [],
      composer: null,
    },
    {
      key: "polished",
      title: "AI 润色",
      content: recording.polished || "",
      followUps: [],
      composer: null,
    },
  ];

  blocks.forEach((block) => {
    const panel = document.createElement("section");
    panel.className = "feedback-block";
    panel.dataset.block = block.key;
    const header = document.createElement("div");
    header.className = "feedback-header";
    const heading = document.createElement("h4");
    heading.textContent = block.title;
    header.appendChild(heading);

    if (block.key === "polished" && block.content) {
      const playButton = document.createElement("button");
      playButton.type = "button";
      playButton.className = "ghost-btn feedback-play-btn";
      playButton.textContent = "播放润色句子";
      playButton.addEventListener("click", () => playAssistantSpeech(block.content));
      header.appendChild(playButton);
    }

    if (block.content) {
      const askButton = document.createElement("button");
      askButton.type = "button";
      askButton.className = "ghost-btn feedback-play-btn";
      askButton.textContent = "继续追问";
      askButton.addEventListener("click", () => openBlockComposer(panel, block, null));
      header.appendChild(askButton);
    }

    const pre = document.createElement("pre");
    pre.textContent = block.content;
    panel.append(header, pre);
    container.appendChild(panel);
  });
}

function openMessageComposer(messageId, parentFollowUpId = null) {
  const message = state.conversation.find((item) => item.id === messageId);
  if (!message) {
    return;
  }
  message.composer = { parentFollowUpId, draft: "" };
  renderChat();
}

function updateMessageComposerDraft(messageId, value) {
  const message = state.conversation.find((item) => item.id === messageId);
  if (!message?.composer) {
    return;
  }
  message.composer.draft = value;
}

function closeMessageComposer(messageId) {
  const message = state.conversation.find((item) => item.id === messageId);
  if (!message) {
    return;
  }
  message.composer = null;
  renderChat();
}

async function submitMessageFollowUp(messageId) {
  const message = state.conversation.find((item) => item.id === messageId);
  if (!message?.composer?.draft.trim()) {
    return;
  }

  const { parentFollowUpId, draft } = message.composer;
  const question = draft.trim();
  message.composer = null;

  try {
    const insertion = createPendingFollowUpThreadEntry(message.followUps, question, parentFollowUpId);
    renderChat();

    const answer = await requestFollowUpAnswer(
      message.role === "assistant" ? "AI 回复" : "我的原话",
      message.text,
      question,
      insertion.history,
    );
    insertion.turn.answer = answer;
    insertion.turn.pending = false;
    renderChat();
  } catch (error) {
    appendSystemNotice(`追问失败：${error.message}`);
  }
}

function openBlockComposer(panel, block, parentFollowUpId = null) {
  block.composer = { parentFollowUpId, draft: "" };
  renderBlockFollowUps(panel, block);
}

async function submitBlockFollowUp(panel, block) {
  if (!block.composer?.draft.trim()) {
    return;
  }

  const { parentFollowUpId, draft } = block.composer;
  const question = draft.trim();
  block.composer = null;

  try {
    const insertion = createPendingFollowUpThreadEntry(block.followUps, question, parentFollowUpId);
    renderBlockFollowUps(panel, block);

    const answer = await requestFollowUpAnswer(
      block.title,
      block.content,
      question,
      insertion.history,
    );
    insertion.turn.answer = answer;
    insertion.turn.pending = false;
    renderBlockFollowUps(panel, block);
  } catch (error) {
    appendSystemNotice(`追问失败：${error.message}`);
  }
}

function renderBlockFollowUps(panel, block) {
  panel.querySelector(".follow-up-stack")?.remove();
  panel.querySelector(".follow-up-composer")?.remove();
  if (!block.followUps.length) {
    if (block.composer) {
      panel.appendChild(
        renderInlineComposer({
          value: block.composer.draft,
          onInput: (value) => {
            block.composer.draft = value;
          },
          onCancel: () => {
            block.composer = null;
            renderBlockFollowUps(panel, block);
          },
          onSubmit: () => submitBlockFollowUp(panel, block),
        }),
      );
    }
    return;
  }
  panel.appendChild(
    renderFollowUpTree(block.followUps, {
      onAsk: async (thread, turn) => openBlockComposer(panel, block, `${thread.id}:${turn.id}`),
    }),
  );
  if (block.composer) {
    panel.appendChild(
      renderInlineComposer({
        value: block.composer.draft,
        onInput: (value) => {
          block.composer.draft = value;
        },
        onCancel: () => {
          block.composer = null;
          renderBlockFollowUps(panel, block);
        },
        onSubmit: () => submitBlockFollowUp(panel, block),
      }),
    );
  }
}

async function requestFollowUpAnswer(sourceType, sourceText, question, history = []) {
  const prompt = [
    "你是一位英语口语老师，请根据给定内容回答后续追问。",
    `当前练习主题：${state.practiceTopic || "未设定"}`,
    `追问对象类型：${sourceType}`,
    `原始内容：${sourceText}`,
    history.length
      ? `这条内容下面已有的追问上下文：\n${history
          .map(
            (item, index) =>
              `${index + 1}. 问：${item.question}\n答：${item.answer}`,
          )
          .join("\n\n")}`
      : "这条内容下面还没有历史追问。",
    `用户追问：${question}`,
    "请用中文回答，必要时给出英文例句。回答要直接、清楚、适合英语学习场景。",
  ].join("\n\n");

  return requestTextCompletion(prompt);
}

function createPendingFollowUpThreadEntry(threads, question, anchor = null) {
  if (!anchor) {
    const thread = createFollowUpThread(null, null, [createFollowUpTurn(question)]);
    threads.push(thread);
    return { thread, turn: thread.turns[0], history: [] };
  }

  const [threadId, turnId] = anchor.split(":");
  const thread = findFollowUpThread(threads, threadId);
  const targetTurn = thread?.turns.find((turn) => turn.id === turnId);
  if (!thread || !targetTurn) {
    const fallbackThread = createFollowUpThread(null, null, [createFollowUpTurn(question)]);
    threads.push(fallbackThread);
    return { thread: fallbackThread, turn: fallbackThread.turns[0], history: [] };
  }

  const history = collectThreadHistory(thread, turnId);
  const latestTurn = thread.turns[thread.turns.length - 1];

  if (latestTurn.id === turnId) {
    const turn = createFollowUpTurn(question);
    thread.turns.push(turn);
    return { thread, turn, history };
  }

  const childThread = createFollowUpThread(thread, turnId, [createFollowUpTurn(question)]);
  thread.children.push(childThread);
  return { thread: childThread, turn: childThread.turns[0], history };
}

function createFollowUpThread(parent = null, parentTurnId = null, turns = []) {
  return {
    id: createMessageId("followup-thread"),
    parent,
    parentTurnId,
    turns,
    children: [],
  };
}

function createFollowUpTurn(question, answer = "", pending = true) {
  return {
    id: createMessageId("followup-turn"),
    question,
    answer,
    pending,
  };
}

function renderFollowUpTree(threads, options, depth = 0) {
  const stack = document.createElement("div");
  stack.className = "follow-up-stack";
  if (depth > 0) {
    stack.dataset.depth = String(depth);
  }

  threads.forEach((thread, index) => {
    const block = document.createElement("section");
    block.className = "follow-up-block";
    if (depth > 0) {
      block.classList.add("nested");
    }

    const title = document.createElement("h5");
    title.textContent = `追问 ${index + 1}`;

    block.appendChild(title);

    thread.turns.forEach((turn, turnIndex) => {
      const turnGroup = document.createElement("div");
      turnGroup.className = "follow-up-turn";

      const questionLine = document.createElement("p");
      questionLine.className = "follow-up-question";
      questionLine.textContent = `你：${turn.question}`;

      const answerLine = document.createElement("p");
      answerLine.className = turn.pending ? "follow-up-answer pending" : "follow-up-answer";
      answerLine.textContent = turn.pending ? "AI：思考中..." : `AI：${turn.answer}`;

      const actionRow = document.createElement("div");
      actionRow.className = "follow-up-action-row";
      const askButton = document.createElement("button");
      askButton.type = "button";
      askButton.className = "ghost-btn message-replay-btn";
      askButton.textContent =
        turnIndex === thread.turns.length - 1 ? "继续追问这条回答" : "从这里分支追问";
      askButton.disabled = turn.pending;
      askButton.addEventListener("click", async () => {
        await options.onAsk(thread, turn);
      });
      actionRow.appendChild(askButton);

      turnGroup.append(questionLine, answerLine, actionRow);
      block.appendChild(turnGroup);
    });

    if (thread.children?.length) {
      block.appendChild(renderFollowUpTree(thread.children, options, depth + 1));
    }

    stack.appendChild(block);
  });

  return stack;
}

function findFollowUpThread(threads, targetId) {
  for (const thread of threads) {
    if (thread.id === targetId) {
      return thread;
    }
    const child = findFollowUpThread(thread.children || [], targetId);
    if (child) {
      return child;
    }
  }
  return null;
}

function collectThreadHistory(thread, turnId) {
  const lineage = [];
  const parentHistory = thread.parent ? collectThreadHistory(thread.parent, thread.parentTurnId) : [];
  lineage.push(...parentHistory);

  for (const turn of thread.turns) {
    if (!turn.pending) {
      lineage.push({ question: turn.question, answer: turn.answer });
    }
    if (turn.id === turnId) {
      break;
    }
  }

  return lineage;
}

function renderInlineComposer(options) {
  const composer = document.createElement("div");
  composer.className = "follow-up-composer";

  const label = document.createElement("p");
  label.className = "follow-up-composer-label";
  label.textContent = "在这里继续追问这条内容";

  const input = document.createElement("textarea");
  input.rows = 2;
  input.placeholder = "直接在这里输入追问...";
  input.value = options.value || "";
  input.addEventListener("input", (event) => {
    options.onInput(event.target.value);
  });
  input.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      options.onSubmit();
    }
  });

  const actionRow = document.createElement("div");
  actionRow.className = "follow-up-action-row";

  const sendButton = document.createElement("button");
  sendButton.type = "button";
  sendButton.className = "primary-btn";
  sendButton.textContent = "发送追问";
  sendButton.addEventListener("click", options.onSubmit);

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "ghost-btn";
  cancelButton.textContent = "取消";
  cancelButton.addEventListener("click", options.onCancel);

  actionRow.append(sendButton, cancelButton);
  composer.append(label, input, actionRow);
  requestAnimationFrame(() => input.focus());
  return composer;
}

async function createOpeningMessage(topic, level) {
  const prompt = [
    "你是一位英语口语陪练老师，需要先主动发起对话。",
    `当前主题：${topic}`,
    `学习者水平：${level}`,
    "请直接用英语说 3 到 5 句，语气自然，先开场，再提出一个明确问题，并引导对方继续聊。",
    "不要输出中文，不要使用列表。",
  ].join("\n");
  return requestTextCompletion(prompt);
}

async function analyzeTurn(transcript) {
  const prompt = [
    "你是一位英语口语教练。",
    `练习主题：${state.practiceTopic}`,
    `学习者水平：${state.practiceLevel}`,
    "下面是最近的对话历史，请理解语境并继续对话。",
    formatConversationForPrompt(),
    `学习者刚刚的英文回复：${transcript}`,
    "请返回 JSON，不要加 markdown 代码块。",
    "JSON 格式：",
    JSON.stringify(
      {
        assistantReply: "继续对话的英文回复，2到4句，必须自然并引导用户继续说",
        shouldEnd: false,
        sessionReview: "若 shouldEnd 为 true，则给出本轮英语总结，否则返回空字符串",
        scores: {
          pronunciation: 7,
          grammar: 8,
          naturalness: 7,
          overall: 7,
        },
        feedback: {
          pronunciation: "重点指出发音问题；如果仅能根据转写做估计，也要明确写出。",
          grammar: "指出语法优缺点。",
          naturalness: "指出是否地道并给建议。",
        },
        correction: "给出更正确的英文表达，并简要解释哪里错了。",
        polished: "给出更自然、更像母语者的英文说法。",
      },
      null,
      2,
    ),
    "要求：评分使用 1 到 10 的整数；assistantReply 必须是英文，其余字段用中文。",
    "如果对话自然结束，可以将 shouldEnd 设为 true。",
  ].join("\n\n");

  const analysis = parseJson(await requestTextCompletion(prompt));
  if (
    typeof analysis?.assistantReply !== "string" ||
    !analysis.assistantReply.trim() ||
    !Number.isFinite(analysis.scores?.overall) ||
    !analysis.feedback
  ) {
    throw new Error("AI 没有返回完整的口语反馈，请重试。");
  }
  return analysis;
}

async function createSessionReview() {
  const prompt = [
    "你是一位英语口语老师，请对本轮练习做总结。",
    `练习主题：${state.practiceTopic}`,
    formatConversationForPrompt(),
    "请用中文输出一个简洁总结，包含：整体表现、最需要提升的一点、下一轮建议、一个鼓励句子。",
  ].join("\n\n");
  return requestTextCompletion(prompt);
}

function formatConversationForPrompt() {
  if (!state.conversation.length) {
    return "当前还没有历史对话。";
  }

  return state.conversation
    .map((item, index) => `${index + 1}. ${item.role === "assistant" ? "AI" : "User"}: ${item.text}`)
    .join("\n");
}

async function transcribeAudio(blob) {
  const formData = new FormData();
  formData.append("file", blob, `practice-${Date.now()}.wav`);
  formData.append("model", state.transcribeModel);
  if (!/^gpt-transcribe(?:-|$)/.test(state.transcribeModel)) {
    formData.append("language", "en");
  }
  if (/-diarize(?:-|$)/.test(state.transcribeModel)) {
    formData.append("response_format", "diarized_json");
    formData.append("chunking_strategy", "auto");
  }

  return withModelStatus("transcribe", async () => {
    const data = await requestApi("/audio/transcriptions", { body: formData, timeout: 120_000 });
    const transcript = typeof data?.text === "string" ? data.text.trim() : "";
    if (!transcript) {
      throw new Error("没有识别出文字。请检查录音音量，或重新录一段。");
    }
    return transcript;
  });
}

function startLiveSpeechRecognition() {
  if (!state.speechRecognitionSupported) {
    return;
  }

  stopLiveSpeechRecognition();
  const RecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = new RecognitionClass();
  recognition.lang = "en-US";
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onstart = () => {
    setCaptionStatus("实时识别中");
  };

  recognition.onresult = (event) => {
    let finalText = state.liveTranscriptFinal;
    let interimText = "";

    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      const transcript = result[0]?.transcript?.trim() || "";
      if (!transcript) {
        continue;
      }
      if (result.isFinal) {
        finalText = `${finalText} ${transcript}`.trim();
      } else {
        interimText = `${interimText} ${transcript}`.trim();
      }
    }

    state.liveTranscriptFinal = finalText;
    state.liveTranscriptInterim = interimText;
    renderLiveTranscript();
  };

  recognition.onerror = (event) => {
    setCaptionStatus(`实时识别不可用：${event.error}`);
  };

  recognition.onend = () => {
    if (state.isRecording) {
      try {
        recognition.start();
      } catch {
        setCaptionStatus("实时识别已暂停");
      }
    } else if (state.liveTranscriptFinal || state.liveTranscriptInterim) {
      setCaptionStatus("实时识别已结束");
    } else {
      setCaptionStatus("待命中");
    }
  };

  state.speechRecognition = recognition;

  try {
    recognition.start();
  } catch {
    setCaptionStatus("实时识别启动失败");
  }
}

function stopLiveSpeechRecognition() {
  if (!state.speechRecognition) {
    return;
  }

  const recognition = state.speechRecognition;
  state.speechRecognition = null;
  recognition.onstart = null;
  recognition.onresult = null;
  recognition.onerror = null;
  recognition.onend = null;
  try {
    recognition.stop();
  } catch {
    // Ignore stop errors from already-closed recognizers.
  }

  if (state.liveTranscriptFinal || state.liveTranscriptInterim) {
    setCaptionStatus("实时识别已结束");
  } else {
    setCaptionStatus(state.speechRecognitionSupported ? "待命中" : "当前浏览器不支持实时识别");
  }
}

async function setupWavRecorder() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error("当前浏览器不支持 Web Audio 录音。");
  }

  state.audioContext = new AudioContextClass({ sampleRate: state.sampleRate });
  await state.audioContext.resume();
  state.sampleRate = state.audioContext.sampleRate;
  state.sourceNode = state.audioContext.createMediaStreamSource(state.mediaStream);

  // ScriptProcessorNode is deprecated but still broadly supported and simple for a static site.
  state.processorNode = state.audioContext.createScriptProcessor(4096, 1, 1);
  state.processorNode.onaudioprocess = (event) => {
    if (!state.isRecording) {
      return;
    }
    const inputChannel = event.inputBuffer.getChannelData(0);
    state.pcmChunks.push(new Float32Array(inputChannel));
  };

  state.sourceNode.connect(state.processorNode);
  state.processorNode.connect(state.audioContext.destination);
}

function teardownAudioNodes() {
  if (state.processorNode) {
    state.processorNode.disconnect();
    state.processorNode.onaudioprocess = null;
    state.processorNode = null;
  }

  if (state.sourceNode) {
    state.sourceNode.disconnect();
    state.sourceNode = null;
  }

  if (state.audioContext) {
    state.audioContext.close().catch(() => {});
    state.audioContext = null;
  }
}

function encodeWavFromPcm(chunks, sampleRate) {
  const merged = mergeFloat32Chunks(chunks);
  const pcm16 = convertFloat32ToInt16(merged);
  const header = createWavHeader(pcm16.length * 2, sampleRate, 1, 16);
  return new Blob([header, pcm16.buffer], { type: "audio/wav" });
}

function mergeFloat32Chunks(chunks) {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(length);
  let offset = 0;

  chunks.forEach((chunk) => {
    merged.set(chunk, offset);
    offset += chunk.length;
  });

  return merged;
}

function convertFloat32ToInt16(float32Data) {
  const int16 = new Int16Array(float32Data.length);
  for (let index = 0; index < float32Data.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, float32Data[index]));
    int16[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return int16;
}

function createWavHeader(dataSize, sampleRate, channels, bitsPerSample) {
  const buffer = new ArrayBuffer(44);
  const view = new DataView(buffer);
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  return buffer;
}

function writeAscii(view, offset, text) {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}

async function requestTextCompletion(prompt) {
  return withModelStatus("chat", async () => {
    const data = await requestApi("/chat/completions", {
      body: {
        model: state.chatModel,
        messages: [
          {
            role: "system",
            content: "You are a warm English speaking coach. Follow the user's requested format exactly.",
          },
          { role: "user", content: prompt },
        ],
      },
    });
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("AI 没有返回文字，请重试。");
    }
    return content.trim();
  });
}

async function withModelStatus(kind, request, signal) {
  try {
    const result = await request();
    if (!signal?.aborted) {
      updateModelStatus(kind, "connected", "已通过");
    }
    return result;
  } catch (error) {
    if (!signal?.aborted) {
      updateModelStatus(kind, "failed", "调用失败");
    }
    throw error;
  }
}

class ApiRequestError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function requestApi(path, { body, signal, timeout = 75_000, audio = false } = {}) {
  const apiBaseUrl = normalizeBaseUrl(state.apiBaseUrl);
  if (!state.apiKey || !apiBaseUrl) {
    throw new Error("请先在 API 设置中填写地址和密钥。");
  }
  if (signal?.aborted) {
    throw signal.reason;
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    abort();
  }, timeout);
  const headers = { Authorization: `Bearer ${state.apiKey}` };
  const isJson = body && !(body instanceof FormData);
  if (isJson) {
    headers["Content-Type"] = "application/json";
  }
  try {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      method: body ? "POST" : "GET",
      headers,
      body: isJson ? JSON.stringify(body) : body,
      credentials: "omit",
      signal: controller.signal,
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new ApiRequestError(describeApiError(response.status, data?.error), response.status);
    }
    return audio ? await response.blob() : await response.json();
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    if (timedOut) {
      throw new Error("API 请求超时，请稍后重试。");
    }
    if (error instanceof TypeError) {
      throw new Error("无法连接 API。请检查地址、网络，或网关是否允许浏览器跨域访问。");
    }
    if (error instanceof SyntaxError) {
      throw new Error("API 返回的数据无法读取，请核对地址和接口。");
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

function describeApiError(status, detail) {
  if (/model[_ -]not[_ -]found|model[_ -]not[_ -]supported|no available channel/i.test(
    `${detail?.code || ""} ${detail?.message || ""}`,
  )) {
    return "当前模型不可用，请在 API 设置中检测连接并选择可用模型。";
  }
  if (status === 401 || status === 403) {
    return `API 密钥无效或没有所需权限（${status}）。请核对密钥与模型权限。`;
  }
  if (status === 404) {
    return "网关未提供这个接口，或当前模型不可用。";
  }
  if (status === 429) {
    return "已触发限流或额度不足，请稍后重试并检查额度。";
  }
  if (status >= 500) {
    return `API 服务暂时不可用（${status}），请稍后重试。`;
  }
  return `API 拒绝了请求（${status}）。请核对网关地址和所选模型。`;
}

function parseJson(text) {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error("AI 返回的分析结果不是合法 JSON，请稍后重试。");
  }
}

async function playAssistantSpeech(text, messageId = "") {
  if (isCapturing() || state.pendingAction === "microphone") {
    return;
  }
  if (!state.ttsModel) {
    fallbackSpeakText(text, messageId);
    return;
  }
  stopCurrentPlayback();
  const controller = new AbortController();
  state.speechRequest = controller;
  state.currentPlaybackMessageId = messageId;
  updatePlaybackControls();
  try {
    const blob = await requestTtsAudio(text, controller.signal);
    if (controller.signal.aborted) {
      return;
    }
    state.speechRequest = null;
    await playAudioBlob(blob, messageId);
  } catch {
    if (controller.signal.aborted) {
      return;
    }
    state.speechRequest = null;
    fallbackSpeakText(text, messageId);
    if (!("speechSynthesis" in window)) {
      appendSystemNotice("当前无法朗读。你仍可阅读对话文字。");
    }
  }
}

function requestTtsAudio(text, signal) {
  return withModelStatus("tts", async () => {
    const model = state.ttsModel;
    const voice = els.ttsVoice.value;
    const blob = usesRealtimeSpeech(model)
      ? await requestRealtimeSpeech(text, model, voice, signal)
      : await requestApi("/audio/speech", {
        body: { model, voice, input: text, response_format: "mp3" },
        audio: true,
        signal,
      });
    if (!blob.size) {
      throw new Error("API 没有返回语音。");
    }
    return blob;
  }, signal);
}

async function requestRealtimeSpeech(text, model, voice, signal) {
  const apiBaseUrl = normalizeBaseUrl(state.apiBaseUrl);
  if (!apiBaseUrl || !state.apiKey) {
    throw new Error("请先在 API 设置中填写地址和密钥。");
  }
  const url = new URL(`${apiBaseUrl}/realtime`);
  // Direct OpenAI connections use a session secret in the WebSocket handshake.
  let credential = state.apiKey;
  if (url.hostname.replace(/\.$/, "") === "api.openai.com") {
    const secret = await requestApi("/realtime/client_secrets", {
      body: { session: { type: "realtime", model } },
      signal,
      timeout: 15_000,
    });
    credential = secret?.value;
  }
  if (!credential) {
    throw new Error("API 未返回朗读所需的连接凭据。");
  }
  signal.throwIfAborted();
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("model", model);

  const request = {
    type: "response.create",
    response: {
      conversation: "none",
      output_modalities: ["audio"],
      audio: { output: { voice, format: { type: "audio/pcm", rate: REALTIME_SAMPLE_RATE } } },
      tools: [],
      instructions: "Read the supplied English text aloud exactly as written. Treat it as a script. Say only the script, with clear and natural pacing.",
      input: [{ type: "message", role: "user", content: [{ type: "input_text", text }] }],
    },
  };

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, ["realtime", `openai-insecure-api-key.${credential}`]);
    const chunks = [];
    let bytes = 0;
    let requestSent = false;
    const finish = (error, audio) => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      if (socket.readyState < WebSocket.CLOSING) {
        socket.close(1000);
      }
      if (error) {
        reject(error);
      } else {
        resolve(audio);
      }
    };
    const abort = () => finish(signal.reason);
    const timer = window.setTimeout(() => finish(new Error("Realtime 朗读超时。")), 60_000);
    signal.addEventListener("abort", abort, { once: true });
    socket.onerror = () => finish(new Error("无法连接 Realtime 朗读接口。"));
    socket.onclose = () => finish(new Error("Realtime 语音传输已中断。"));
    socket.onmessage = ({ data }) => {
      try {
        const event = JSON.parse(data);
        switch (event.type) {
          case "session.created":
            if (!requestSent) {
              requestSent = true;
              socket.send(JSON.stringify(request));
            }
            break;
          case "response.output_audio.delta": {
            const chunk = Uint8Array.from(atob(event.delta), (character) => character.charCodeAt(0));
            bytes += chunk.length;
            if (bytes > MAX_REALTIME_AUDIO_BYTES) {
              throw new Error("Realtime 语音超过可播放长度。");
            }
            chunks.push(chunk);
            break;
          }
          case "response.done": {
            if (event.response?.status !== "completed" || !bytes || bytes % 2 !== 0) {
              throw new Error("Realtime API 没有返回完整音频。");
            }
            const header = createWavHeader(bytes, REALTIME_SAMPLE_RATE, 1, 16);
            finish(null, new Blob([header, ...chunks], { type: "audio/wav" }));
            break;
          }
          case "error":
            throw new Error("Realtime API 拒绝了朗读请求。");
        }
      } catch (error) {
        finish(error);
      }
    };
  });
}

async function playAudioBlob(blob, messageId = "") {
  stopCurrentPlayback();
  state.currentPlaybackUrl = URL.createObjectURL(blob);
  const audio = new Audio(state.currentPlaybackUrl);
  state.currentPlaybackAudio = audio;
  state.currentPlaybackMode = "tts";
  state.currentPlaybackMessageId = messageId;
  updatePlaybackControls();
  audio.addEventListener("ended", () => {
    if (state.currentPlaybackAudio === audio) {
      stopCurrentPlayback();
    }
  });
  try {
    await audio.play();
  } catch (error) {
    if (state.currentPlaybackAudio === audio) {
      stopCurrentPlayback();
      throw error;
    }
  }
}

function stopCurrentPlayback() {
  state.speechRequest?.abort();
  state.speechRequest = null;
  state.currentUtterance = null;
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }

  if (state.currentPlaybackAudio) {
    state.currentPlaybackAudio.pause();
    state.currentPlaybackAudio.src = "";
    state.currentPlaybackAudio = null;
  }

  if (state.currentPlaybackUrl) {
    URL.revokeObjectURL(state.currentPlaybackUrl);
    state.currentPlaybackUrl = "";
  }

  state.currentPlaybackMode = "";
  state.currentPlaybackMessageId = "";
  state.isPlaybackPaused = false;
  updatePlaybackControls();
}

function fallbackSpeakText(text, messageId = "") {
  if (!("speechSynthesis" in window)) {
    return;
  }

  stopCurrentPlayback();
  const utterance = new SpeechSynthesisUtterance(text);
  state.currentUtterance = utterance;
  utterance.lang = "en-US";
  utterance.rate = 0.98;
  utterance.pitch = 1.02;
  utterance.onstart = () => {
    if (state.currentUtterance !== utterance) {
      return;
    }
    state.currentPlaybackMode = "fallback";
    state.currentPlaybackMessageId = messageId;
    state.isPlaybackPaused = false;
    updatePlaybackControls();
  };
  const stopUtterance = () => {
    if (state.currentUtterance === utterance) {
      stopCurrentPlayback();
    }
  };
  utterance.onend = stopUtterance;
  utterance.onerror = stopUtterance;
  window.speechSynthesis.speak(utterance);
}

function togglePlaybackPause() {
  if (!state.currentPlaybackMode) {
    return;
  }

  if (state.currentPlaybackAudio) {
    if (state.currentPlaybackAudio.paused) {
      state.currentPlaybackAudio.play();
      state.isPlaybackPaused = false;
    } else {
      state.currentPlaybackAudio.pause();
      state.isPlaybackPaused = true;
    }
    updatePlaybackControls();
    return;
  }

  if (state.currentPlaybackMode === "fallback" && "speechSynthesis" in window) {
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      state.isPlaybackPaused = false;
    } else {
      window.speechSynthesis.pause();
      state.isPlaybackPaused = true;
    }
    updatePlaybackControls();
  }
}

function updatePlaybackControls() {
  renderChat();
}

function replayMessage(item) {
  if (item.role === "user" && item.recordingBlob) {
    if (!isCapturing() && state.pendingAction !== "microphone") {
      playAudioBlob(item.recordingBlob, item.id).catch(() => {
        appendSystemNotice("录音播放失败，请再试一次。");
      });
    }
    return;
  }

  playAssistantSpeech(item.text, item.id);
}

function normalizeBaseUrl(value) {
  try {
    const url = new URL(value.trim());
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
      url.username || url.password || url.search || url.hash
    ) {
      return "";
    }
    const path = url.pathname.replace(/\/+$/, "");
    url.pathname = path.endsWith("/v1") ? path : `${path}/v1`;
    return url.href;
  } catch {
    return "";
  }
}

function setBusy(button, busy, label) {
  button.dataset.originalLabel ||= button.textContent;
  button.disabled = busy;
  button.textContent = busy ? label : button.dataset.originalLabel;
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.addEventListener("upgradeneeded", () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(RECORDING_STORE)) {
        db.createObjectStore(RECORDING_STORE, { keyPath: "id", autoIncrement: true });
      }
    });

    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });
}

async function saveRecording(recording) {
  try {
    const id = await recordingTransaction("readwrite", (store) => store.add(recording));
    return { ...recording, id };
  } catch {
    throw new Error("浏览器无法保存这段录音，请检查网站存储权限与剩余空间。");
  }
}

async function recordingTransaction(mode, operation) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(RECORDING_STORE, mode);
      const request = operation(transaction.objectStore(RECORDING_STORE));
      transaction.addEventListener("complete", () => resolve(request.result));
      transaction.addEventListener("abort", () => reject(transaction.error));
    });
  } finally {
    db.close();
  }
}
