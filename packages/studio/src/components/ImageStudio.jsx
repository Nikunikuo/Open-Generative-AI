"use client";

import { useState, useRef, useEffect } from "react";
import { generateImage } from "../muapi.js";
import { t2iModels, getModelById } from "../models.js";
import ReferenceImageStrip from "./ReferenceImageStrip";
import CameraControls from "./CameraControls";
import { buildT2iPromptForProvider } from "../lib/promptUtils.js";
import { readHistoryFromDb, writeHistoryToDb } from "../lib/historyStore.js";

// ── Helpers ──────────────────────────────────────────────────────────────────
function modelLabel(id) {
  return getModelById(id)?.name ?? id ?? "";
}

function speedLabel(id) {
  const MAP = {
    "gemini-3.1-flash-image-preview": "thinking fast",
    "gemini-3-pro-image-preview": "thinking pro",
    "gemini-2.5-flash-image": "flash",
    "imagen-4.0-generate-001": "imagen 4",
  };
  return MAP[id] ?? "fast";
}

function formatTs(iso) {
  const d = new Date(iso);
  const now = new Date();
  const diffH = (now - d) / 3_600_000;
  if (diffH < 1) return "たった今";
  if (diffH < 24) return `${Math.floor(diffH)}時間前`;
  const diffD = Math.floor(diffH / 24);
  return diffD === 1 ? "昨日" : `${diffD}日前`;
}

/** 外部ホスト（Novita S3 等）の署名 URL は Referer で弾かれることがある */
function imgDisplayProps(url) {
  if (!url || typeof url !== "string") return {};
  return /^https?:\/\//i.test(url) ? { referrerPolicy: "no-referrer" } : {};
}

async function dlImage(url, filename) {
  try {
    const blob = await fetch(url, { referrerPolicy: "no-referrer" }).then(r => r.blob());
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob), download: filename,
    });
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(a.href);
  } catch { window.open(url, "_blank"); }
}

const ASPECT_RATIOS = ["1:1","2:3","3:2","3:4","4:3","4:5","5:4","9:16","16:9","21:9"];
const RESOLUTIONS = ["HD", "FHD", "2K", "4K", "8K"];

// ── Main Component ────────────────────────────────────────────────────────────
export default function ImageStudio() {
  const SETTINGS_KEY = "hg_imagestudio_settings_v5";
  const LEGACY_SETTINGS_KEY = "hg_imagestudio_v4";
  const LEGACY_HISTORY_KEY = "hg_imagestudio_history_v2";
  const LEGACY_HISTORY_BACKUP_KEY = "hg_imagestudio_history_v1";
  
  // Novita アカウントで存在する LoRA 名のみ有効。存在しない名前を送ると崩れた画像になり得るためプリセットは「なし」のみ（自前 ID は入力）
  const PRESET_LORAS = [{ name: "なし", id: "" }];

  const [selectedModelId, setSelectedModelId] = useState(t2iModels[0].id);
  const [selectedAr,      setSelectedAr]      = useState("16:9");
  const [selectedRes,     setSelectedRes]     = useState("2K");
  const [prompt,          setPrompt]          = useState("");
  const [negativePrompt,  setNegativePrompt]  = useState("");
  const [negativeEnabled, setNegativeEnabled] = useState(false);
  const [quantity,        setQuantity]        = useState(1);
  const [aiPrompt,        setAiPrompt]        = useState(false);
  const [selectedLoraId,  setSelectedLoraId]  = useState(""); // empty means no LoRA
  const [loraStrength,    setLoraStrength]    = useState(0.8);
  const [loraDrop,        setLoraDrop]        = useState(false);

  // Camera State
  const [cameraState, setCameraState] = useState({
      camera: "Modular 8K Digital",
      lens: "Creative Tilt Lens",
      focal: 35,
      aperture: "f/1.4"
  });
  const [showCamera, setShowCamera] = useState(false);

  const [references, setReferences] = useState([]);
  const [novitaImageMode, setNovitaImageMode] = useState("txt2img");
  const [img2imgStrength, setImg2imgStrength] = useState(0.45);
  const fileInputRef = useRef(null);
  const [uploadType, setUploadType] = useState("general");

  const [modelDrop, setModelDrop] = useState(false);
  const [arDrop,    setArDrop]    = useState(false);
  const [resDrop,   setResDrop]   = useState(false);
  const [generating,      setGenerating]      = useState(false);
  const [generateError,   setGenerateError]   = useState(null);
  const [fullscreenUrl,   setFullscreenUrl]   = useState(null);
  const [activeTab,       setActiveTab]       = useState("personal");
  const [history,         setHistory]         = useState([]);
  const [monthCount,      setMonthCount]      = useState(0);
  const [historyHydrated, setHistoryHydrated] = useState(false);

  const taRef        = useRef(null);
  const modelDDRef   = useRef(null);
  const arDDRef      = useRef(null);
  const resDDRef     = useRef(null);
  const loraDDRef    = useRef(null);
  const novitaRefreshSeenRef = useRef(new Set());
  const selectedModel = getModelById(selectedModelId) ?? t2iModels[0];

  const parseNovitaTaskIdFromAny = (img) => {
    if (!img || typeof img !== "object") return null;
    const fromField =
      (typeof img.novitaTaskId === "string" && img.novitaTaskId) ||
      (typeof img.task_id === "string" && img.task_id) ||
      null;
    if (fromField) return fromField;
    if (typeof img.id === "string") {
      const m = img.id.match(/^novita-([0-9a-f-]{30,})$/i);
      if (m?.[1]) return m[1];
    }
    return null;
  };

  const normalizeStoredHistory = (input) => {
    let storedHistory = Array.isArray(input) ? input : [];
    if (storedHistory.length > 0 && storedHistory[0].url) {
      storedHistory = [{ id: "legacy", prompt: "以前に生成された画像", images: storedHistory }];
    }
    storedHistory = storedHistory
      .map((g) => ({
        ...g,
        images: Array.isArray(g.images) ? g.images.filter((img) => !img.isGenerating) : [],
      }))
      .filter((g) => g.images.length > 0);
    return storedHistory;
  };

  const compactHistoryForStorage = (groups) => {
    const arr = Array.isArray(groups) ? groups : [];
    return arr.map((g) => ({
      id: g.id,
      prompt: g.prompt,
      negativePrompt: g.negativePrompt,
      model: g.model,
      aspect_ratio: g.aspect_ratio,
      resolution: g.resolution,
      timestamp: g.timestamp,
      // fullPrompt は巨大になりやすいので保存しない（消滅対策）
      references: Array.isArray(g.references)
        ? g.references.map((r) => ({ id: r.id, tag: r.tag, type: r.type, mimeType: r.mimeType }))
        : [],
      images: (Array.isArray(g.images) ? g.images : []).map((img) => {
        const taskId = parseNovitaTaskIdFromAny(img);
        const compact = {
          id: img.id,
          isGenerating: Boolean(img.isGenerating),
          isError: Boolean(img.isError),
          errorMessage: img.isError ? String(img.errorMessage || "").slice(0, 180) : undefined,
          resolution: img.resolution,
          url: img.url, // 表示即時性のため残す
        };
        if (taskId) {
          compact.novitaTaskId = taskId;
          compact.task_id = taskId;
        }
        return compact;
      }),
    }));
  };

  const writeHistorySafely = async (rawHistory) => {
    let next = Array.isArray(rawHistory) ? [...rawHistory] : [];
    while (next.length >= 0) {
      try {
        const storable = compactHistoryForStorage(next);
        await writeHistoryToDb(storable);
        return next;
      } catch {
        if (next.length === 0) return [];
        next = next.slice(0, Math.max(0, next.length - 5));
      }
    }
    return [];
  };

  /* persistence */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const d = JSON.parse(
          localStorage.getItem(SETTINGS_KEY) ??
            localStorage.getItem(LEGACY_SETTINGS_KEY) ??
            "{}",
        );
        if (d.selectedModelId && getModelById(d.selectedModelId)) setSelectedModelId(d.selectedModelId);
        if (d.selectedAr) setSelectedAr(d.selectedAr);
        if (d.selectedRes) setSelectedRes(d.selectedRes);
        if (d.prompt) setPrompt(d.prompt);
        if (d.negativePrompt) setNegativePrompt(d.negativePrompt);
        if (typeof d.negativeEnabled === "boolean") setNegativeEnabled(d.negativeEnabled);

        let storedHistory = [];
        try {
          const fromDb = await readHistoryFromDb();
          if (Array.isArray(fromDb) && fromDb.length > 0) storedHistory = fromDb;
        } catch {}
        if (storedHistory.length === 0) {
          try {
            const main = JSON.parse(localStorage.getItem(LEGACY_HISTORY_KEY) ?? "[]");
            if (Array.isArray(main) && main.length > 0) storedHistory = main;
          } catch {}
        }
        if (storedHistory.length === 0) {
          try {
            const backup = JSON.parse(localStorage.getItem(LEGACY_HISTORY_BACKUP_KEY) ?? "[]");
            if (Array.isArray(backup) && backup.length > 0) storedHistory = backup;
          } catch {}
        }
        if (storedHistory.length === 0 && Array.isArray(d.history) && d.history.length > 0) {
          storedHistory = d.history; // migrate from old key
        }
        const normalized = normalizeStoredHistory(storedHistory);
        if (!cancelled) setHistory(normalized);
        if (normalized.length > 0) {
          try {
            await writeHistoryToDb(compactHistoryForStorage(normalized));
          } catch {}
        }

        if (d.cameraState) setCameraState(d.cameraState);
        if (d.novitaImageMode === "img2img" || d.novitaImageMode === "txt2img") {
          setNovitaImageMode(d.novitaImageMode);
        }
        if (Number.isFinite(Number(d.img2imgStrength))) {
          const s = Number(d.img2imgStrength);
          setImg2imgStrength(Math.min(1, Math.max(0, s)));
        }

        const currentMonth = new Date().toISOString().slice(0, 7);
        setMonthCount(parseInt(localStorage.getItem(`genCount_${currentMonth}`) || "0"));
      } catch {
        // no-op
      } finally {
        if (!cancelled) setHistoryHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const payload = {
          selectedModelId,
          selectedAr,
          selectedRes,
          prompt,
          negativePrompt,
          negativeEnabled,
          cameraState,
          novitaImageMode,
          img2imgStrength,
        };
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(payload));
      } catch {}
    }, 600);
    return () => clearTimeout(t);
  }, [selectedModelId, selectedAr, selectedRes, prompt, negativePrompt, negativeEnabled, cameraState, novitaImageMode, img2imgStrength]);

  useEffect(() => {
    if (!historyHydrated) return;
    const t = setTimeout(() => {
      const normalized = normalizeStoredHistory(history).slice(0, 50);
      writeHistorySafely(normalized).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [history, historyHydrated]);

  useEffect(() => {
    if (!historyHydrated) return;
    const flush = () => {
      try {
        const payload = {
          selectedModelId,
          selectedAr,
          selectedRes,
          prompt,
          negativePrompt,
          negativeEnabled,
          cameraState,
          novitaImageMode,
          img2imgStrength,
        };
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(payload));
      } catch {}
    };
    window.addEventListener("beforeunload", flush);
    return () => window.removeEventListener("beforeunload", flush);
  }, [selectedModelId, selectedAr, selectedRes, prompt, negativePrompt, negativeEnabled, history, cameraState, novitaImageMode, img2imgStrength, historyHydrated]);

  useEffect(() => {
    if (references.length === 0 && novitaImageMode === "img2img") {
      setNovitaImageMode("txt2img");
    }
  }, [references, novitaImageMode]);

  useEffect(() => {
    if (!historyHydrated) return;
    const targets = [];
    history.forEach((g) => {
      (Array.isArray(g.images) ? g.images : []).forEach((img) => {
        const taskId = parseNovitaTaskIdFromAny(img);
        if (!taskId) return;
        if (img.url) return; // URL already present
        if (novitaRefreshSeenRef.current.has(taskId)) return;
        novitaRefreshSeenRef.current.add(taskId);
        targets.push({ taskId, imgId: img.id });
      });
    });
    if (targets.length === 0) return;

    targets.forEach(async ({ taskId, imgId }) => {
      try {
        const res = await fetch(`/api/novita/task-url?task_id=${encodeURIComponent(taskId)}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.url) return;
        setHistory((prev) =>
          prev.map((g) => ({
            ...g,
            images: (Array.isArray(g.images) ? g.images : []).map((img) =>
              img.id === imgId ? { ...img, url: data.url, novitaTaskId: taskId } : img
            ),
          })),
        );
      } catch {
        // ignore; next reload can retry
      }
    });
  }, [historyHydrated, history]);

  /* close dropdowns on outside click */
  useEffect(() => {
    const h = (e) => {
      if (modelDrop && modelDDRef.current && !modelDDRef.current.contains(e.target)) setModelDrop(false);
      if (arDrop    && arDDRef.current    && !arDDRef.current.contains(e.target))    setArDrop(false);
      if (resDrop   && resDDRef.current   && !resDDRef.current.contains(e.target))   setResDrop(false);
      if (loraDrop  && loraDDRef.current  && !loraDDRef.current.contains(e.target))  setLoraDrop(false);
    };
    window.addEventListener("click", h);
    return () => window.removeEventListener("click", h);
  }, [modelDrop, arDrop, resDrop]);

  const resizeTA = () => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 400) + "px";
  };

  const triggerUpload = (type) => {
    setUploadType(type);
    if (fileInputRef.current) fileInputRef.current.click();
  };

  const handleFileChange = (e) => {
    const files = Array.from(e.target.files);
    if (!files.length) return;

    files.forEach(file => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = ev.target.result;
        setReferences(prev => {
           const nextIdx = prev.length + 1;
           return [...prev, {
             id: Date.now().toString() + Math.random(),
             tag: `@image${nextIdx}`,
             type: uploadType,
             dataUrl,
             mimeType: file.type
           }];
        });
      };
      reader.readAsDataURL(file);
    });

    e.target.value = ""; // clear
  };

  const handleGenerate = async () => {
    if (generating || !prompt.trim()) return;
    setGenerating(true);
    setGenerateError(null);
    try {
      const fullPrompt = buildT2iPromptForProvider(
        getModelById(selectedModelId)?.provider,
        prompt.trim(),
        cameraState,
        selectedRes,
      );

      const currentPromptText = prompt.trim();
      const currentNegText = negativeEnabled ? negativePrompt.trim() : "";
      const currentRefs = [...references];
      
      const jobs = Array(quantity).fill(0).map((_, i) => ({ 
          isGenerating: true, 
          id: `job-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 9)}`,
          resolution: selectedRes
      }));

      setHistory(prev => {
         const top = prev[0];
         if (top && top.prompt === currentPromptText) {
             return [{ 
                 ...top, 
                 images: [...jobs, ...top.images] 
             }, ...prev.slice(1)];
         } else {
               return [{
                 id: Date.now().toString(),
                 prompt: currentPromptText,
                 negativePrompt: currentNegText,
                 fullPrompt,
                 model: selectedModelId,
                 aspect_ratio: selectedAr,
                 resolution: selectedRes,
                 images: jobs,
                 references: currentRefs.map(r => ({ ...r, dataUrl: undefined })), // Base64肥大化を防ぐため履歴からは破棄
                 timestamp: new Date().toISOString()
             }, ...prev.slice(0, 49)];
         }
      });

      const promises = jobs.map(async (job) => {
         try {
           const res = await generateImage("", {
             model: selectedModelId,
             prompt: fullPrompt,
             negative_prompt: currentNegText,
             aspect_ratio: selectedAr,
             output_mime_type:
               getModelById(selectedModelId)?.provider === "novita-txt2img"
                 ? "image/jpeg"
                 : "image/png",
             references: currentRefs,
             novita_image_mode: novitaImageMode,
             img2img_strength: img2imgStrength,
             quantity: 1, // 1個ずつのリクエストとして送信
             loras: selectedLoraId ? [{ model_name: selectedLoraId, strength: loraStrength }] : [],
           });
           return { jobId: job.id, success: true, data: res };
         } catch (e) {
           return { jobId: job.id, success: false, error: e };
         }
      });

      const results = await Promise.all(promises);

      const successfulCount = results.filter(r => r.success && r.data?.url).length;
      if (successfulCount > 0) {
          const currentMonth = new Date().toISOString().slice(0, 7);
          const newCount = parseInt(localStorage.getItem(`genCount_${currentMonth}`) || "0") + successfulCount;
          localStorage.setItem(`genCount_${currentMonth}`, newCount.toString());
          setMonthCount(newCount);
      }

      setHistory(prev => {
          let out = [...prev];
          let updated = false;

          results.forEach(res => {
              for (let gIdx = 0; gIdx < out.length; gIdx++) {
                  const g = out[gIdx];
                  const iIdx = g.images.findIndex(img => img.id === res.jobId);
                  
                  if (iIdx !== -1) {
                      updated = true;
                      let newImages = [...g.images];
                      
                      if (res.success && res.data?.url) {
                          const novitaTaskId =
                            typeof res.data?.task_id === "string"
                              ? res.data.task_id
                              : (typeof res.data?.id === "string" && res.data.id.startsWith("novita-")
                                  ? res.data.id.replace(/^novita-/, "")
                                  : null);
                          newImages[iIdx] = { 
                              ...g.images[iIdx], 
                              isGenerating: false, 
                              id: res.data.id ?? `gen-${res.jobId}`, 
                              url: res.data.url,
                              ...(novitaTaskId ? { novitaTaskId, task_id: novitaTaskId } : {})
                          };
                      } else {
                          // エラー枠として残し、内容を表示する
                          newImages[iIdx] = { 
                              ...g.images[iIdx], 
                              isGenerating: false, 
                              isError: true, 
                              errorMessage: res.error?.message || "エラーが発生しました" 
                          };
                      }
                      
                      out[gIdx] = { ...g, images: newImages };
                      break;
                  }
              }
          });

          if (updated) {
               return out.filter(g => g.images.length > 0);
          }
          return out;
      });

      const errors = results.filter(r => !r.success);
      if (errors.length > 0) {
         setGenerateError(errors[0].error?.message || "一部の画像生成に失敗しました");
      }

    } catch (e) {
      const msg = (e?.message ?? String(e)).slice(0, 280);
      setGenerateError(msg);
      setTimeout(() => setGenerateError(null), 8000);
    } finally {
      setGenerating(false);
    }
  };

  const updateCameraState = (key, val) => {
      setCameraState(prev => ({ ...prev, [key]: val }));
  };

  const handleDeleteImage = (imgId) => {
    setHistory(prev => prev.map(g => ({
        ...g,
        images: g.images.filter(img => img.id !== imgId)
    })).filter(g => g.images.length > 0));
  };

  const handleReuse = (group, includeRefs) => {
      setPrompt(group.prompt);
      if (group.negativePrompt) {
          setNegativePrompt(group.negativePrompt);
          setNegativeEnabled(true);
      } else {
          setNegativeEnabled(false);
      }
      if (includeRefs && group.references) {
          setReferences(group.references);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ── RENDER ──────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-screen bg-[#0f0f0f] text-white overflow-hidden selection:bg-[#d9ff00]/30 selection:text-[#d9ff00]" style={{ fontFamily: "'Inter', sans-serif" }}>

      {/* ═══════════════════ LEFT SIDEBAR (GENERATOR) ════════════════════════ */}
      <aside className="w-[320px] shrink-0 flex flex-col bg-[#111111] border-r border-white/[0.05] relative shadow-2xl z-10">

        {/* Scrollable area */}
        <div className="flex-1 overflow-y-auto pb-4" style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}>
          
          {/* Main Title replace the clutter */}
          <div className="px-4 pt-6 pb-2">
              <span className="text-[18px] font-extrabold tracking-tight text-white/90">Image Studio</span>
          </div>
          
          {/* Model */}
          <div className="px-4 py-4">
            <div className="text-[10px] font-bold text-white/35 mb-2">モデル</div>
            <div className="relative flex items-center gap-2" ref={modelDDRef}>
              <button
                onClick={e => { e.stopPropagation(); setModelDrop(o => !o); }}
                className="flex-1 flex items-center gap-2 px-3 py-3 bg-white/[0.04] hover:bg-white/[0.06] rounded-xl border border-white/[0.06] transition-all"
              >
                <div className="w-5 h-5 rounded flex items-center justify-center shrink-0 bg-white text-black font-black text-[11px]">G</div>
                <span className="flex-1 text-left text-[13px] font-bold text-white/90 truncate">{selectedModel.name}</span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-white/30 shrink-0"><path d="M6 9l6 6 6-6"/></svg>
              </button>
              <button onClick={() => setShowCamera(!showCamera)} className={`w-11 h-11 shrink-0 flex items-center justify-center rounded-xl border transition-all ${showCamera ? "bg-[#d9ff00]/10 border-[#d9ff00]/40 text-[#d9ff00]" : "bg-white/[0.04] hover:bg-white/[0.06] border-white/[0.06] text-white/60"}`}>
                 <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
              </button>

              {modelDrop && (
                <div className="absolute top-[calc(100%+8px)] left-0 right-0 z-50 bg-[#141414] rounded-xl border border-white/[0.08] shadow-2xl overflow-hidden py-1">
                  {t2iModels.map(m => (
                    <button key={m.id}
                      onClick={() => { setSelectedModelId(m.id); setModelDrop(false); }}
                      className="w-full flex items-center justify-between px-4 py-3 text-[13px] hover:bg-white/[0.06] transition-colors text-left gap-2"
                    >
                      <span className={`font-semibold ${m.id === selectedModelId ? "text-[#d9ff00]" : "text-white/60"}`}>{m.name}</span>
                      {m.id === selectedModelId && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#d9ff00" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            
            {/* Camera Overlay */}
            {showCamera && (
                <div className="mt-4 bg-[#141414]/90 backdrop-blur-md rounded-2xl border border-white/5 shadow-2xl h-[330px]">
                    <CameraControls state={cameraState} onChange={updateCameraState} />
                </div>
            )}
          </div>

          {/* Reference Info Area */}
          <div className="px-4 py-1">
             <div className="flex items-center justify-between text-[10px] font-bold text-white/35 mb-2">
                 <span>参照</span>
                 <span>{references.length}/14</span>
             </div>
             <div className="flex gap-2">
                 <button onClick={() => triggerUpload("style")} className="flex-1 flex flex-col items-center justify-center gap-1.5 py-4 bg-white/[0.03] hover:bg-white/[0.06] rounded-xl border border-white/[0.04] border-dashed transition-all">
                     <span className="text-[18px]">☆</span>
                     <span className="text-[10px] font-bold text-white/50">スタイル</span>
                 </button>
                 <button onClick={() => triggerUpload("character")} className="flex-1 flex flex-col items-center justify-center gap-1.5 py-4 bg-white/[0.03] hover:bg-white/[0.06] rounded-xl border border-white/[0.04] border-dashed transition-all">
                     <span className="text-[18px]">👤</span>
                     <span className="text-[10px] font-bold text-white/50">キャラクター</span>
                 </button>
                 <button onClick={() => triggerUpload("general")} className="flex-1 flex flex-col items-center justify-center gap-1.5 py-4 bg-white/[0.03] hover:bg-white/[0.06] rounded-xl border border-white/[0.04] border-dashed transition-all">
                     <span className="text-[18px]">+</span>
                     <span className="text-[10px] font-bold text-white/50">追加</span>
                 </button>
                 <input type="file" multiple accept="image/*" className="hidden" ref={fileInputRef} onChange={handleFileChange} />
             </div>
          </div>
          
          <ReferenceImageStrip 
            references={references} 
            onInsertMention={(tag) => setPrompt(p => p ? p + " " + tag : tag)} 
            onRemove={(id) => setReferences(prev => prev.filter(r => r.id !== id))} 
          />

          {getModelById(selectedModelId)?.provider === "novita-txt2img" && references.length > 0 && (
            <div className="px-4 mt-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-bold text-white/70">参照画像モード</div>
                  <button
                    onClick={() => setNovitaImageMode((m) => (m === "img2img" ? "txt2img" : "img2img"))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${novitaImageMode === "img2img" ? "bg-[#d9ff00]/80" : "bg-white/20"}`}
                    title="img2imgトグル"
                  >
                    <span
                      className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-black transition-transform"
                      style={{ transform: novitaImageMode === "img2img" ? "translateX(20px)" : "translateX(0px)" }}
                    />
                  </button>
                </div>
                <div className="mt-2 text-[10px] text-white/45">
                  {novitaImageMode === "img2img" ? "img2img: 先頭参照画像を元に生成" : "txt2img: 参照画像を使わずテキストのみ"}
                </div>
                {novitaImageMode === "img2img" && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[10px] text-white/55 mb-1">
                      <span>strength</span>
                      <span className="font-mono text-[#d9ff00]/90">{img2imgStrength.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min="0.1"
                      max="0.9"
                      step="0.05"
                      value={img2imgStrength}
                      onChange={(e) => setImg2imgStrength(parseFloat(e.target.value))}
                      className="w-full accent-[#d9ff00] h-1 bg-white/10 rounded-full appearance-none cursor-pointer"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Prompt */}
          <div className="px-4 py-4 mt-2">
            <div className="text-[10px] font-bold text-white/35 mb-2">プロンプト</div>
            
            <div className="bg-white/[0.02] border border-white/[0.05] rounded-xl overflow-hidden focus-within:border-white/15 focus-within:bg-white/[0.03] transition-all">
                <textarea
                ref={taRef}
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                onInput={resizeTA}
                onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); handleGenerate(); } }}
                placeholder="画像を説明してください。@を使って参照を追加できます。"
                className="w-full bg-transparent p-4 pb-2 text-[14px] leading-relaxed text-white/90 placeholder:text-white/20 focus:outline-none resize-none"
                style={{ minHeight: "240px", maxHeight: "400px" }}
                />

                {/* Negative Prompt Input */}
                <div className="px-4 pb-2">
                   <div className="flex items-center gap-2 mb-2">
                      <button onClick={() => setNegativeEnabled(o => !o)}
                          className="relative w-7 h-4 rounded-full shrink-0 transition-colors"
                          style={{ background: negativeEnabled ? "rgba(248,113,113,0.8)" : "rgba(255,255,255,0.1)" }}>
                          <span className="absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-black shadow transition-transform"
                          style={{ transform: negativeEnabled ? "translateX(12px)" : "translateX(0)" }} />
                      </button>
                      <span className="text-[11px] font-semibold text-white/40">ネガティブ制約（排除要素）</span>
                   </div>
                   
                   {negativeEnabled && (
                     <div className="relative border border-white/[0.05] rounded-lg bg-black/40 p-2 overflow-hidden focus-within:border-white/20 transition-colors">
                       <span className="absolute top-2.5 left-2 text-[10px] font-bold px-1.5 py-0.5 rounded text-red-400 bg-red-400/10 uppercase tracking-widest shrink-0 pointer-events-none">NEGA</span>
                       <input 
                          type="text"
                          value={negativePrompt}
                          onChange={e => setNegativePrompt(e.target.value)}
                          placeholder="絶対に描いてほしくない要素（帽子・車など）"
                          className="w-full bg-transparent pl-[60px] pr-2 py-1 text-[13px] text-white/80 placeholder:text-white/20 focus:outline-none"
                       />
                     </div>
                   )}
                </div>

                {/* AI Prompt Toggle inside textarea container */}
                <div className="flex items-center gap-2 px-4 pb-3">
                    <button onClick={() => setAiPrompt(o => !o)}
                        className="relative w-7 h-4 rounded-full shrink-0 transition-colors"
                        style={{ background: aiPrompt ? "white" : "rgba(255,255,255,0.1)" }}>
                        <span className="absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-black shadow transition-transform"
                        style={{ transform: aiPrompt ? "translateX(12px)" : "translateX(0)" }} />
                    </button>
                    <span className="text-[11px] font-semibold text-white/40">AIプロンプト</span>
                </div>
            </div>
          </div>

          {/* Error */}
          {generateError && (
            <div className="mx-4 mb-2 px-3 py-2.5 rounded-xl border" style={{ background: "rgba(239,68,68,0.08)", borderColor: "rgba(239,68,68,0.2)" }}>
              <p className="text-[11px] text-red-500 font-medium leading-relaxed">{generateError}</p>
            </div>
          )}
          {/* ════ Moved Generative Controls (Quant, AR, Res, Generate) ════ */}
          <div className="px-4 mt-2 pb-8">
             <div className="flex items-center gap-2 mb-4 bg-white/[0.03] rounded-xl p-2 border border-white/[0.04]">
                 {/* Quantity */}
                 <div className="flex items-center justify-between gap-3 bg-[#111] hover:bg-[#151515] rounded-xl px-3 py-2.5 shrink-0 transition-colors cursor-default border border-white/[0.02]">
                     <button onClick={() => setQuantity(q => Math.max(1, q - 1))} className="text-white/40 hover:text-[#d9ff00] text-xl leading-none w-5 pb-0.5 transition-colors">−</button>
                     <span className="text-[14px] font-black w-3 text-center text-white/90">{quantity}</span>
                     <button onClick={() => setQuantity(q => Math.min(4, q + 1))} className="text-white/40 hover:text-[#d9ff00] text-xl leading-none w-5 pb-0.5 transition-colors">+</button>
                 </div>
                 {/* Aspect ratio */}
                 <div className="relative flex-1" ref={arDDRef}>
                     <button onClick={() => setArDrop(o => !o)} className="w-full flex items-center justify-center gap-2 bg-[#111] hover:bg-[#151515] rounded-xl py-2.5 transition-colors border border-white/[0.02]">
                         <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-white/50"><rect x="3" y="6" width="18" height="12" rx="2"/></svg>
                         <span className="text-[13px] font-bold text-white/90">{selectedAr}</span>
                     </button>
                     {arDrop && (
                         <div className="absolute bottom-[calc(100%+8px)] left-0 w-[140px] bg-[#141414] rounded-xl border border-white/[0.08] shadow-2xl py-1 z-[100]">
                             <div className="grid grid-cols-2 gap-1 p-2">
                                 {ASPECT_RATIOS.map(ar => (
                                     <button key={ar} onClick={() => { setSelectedAr(ar); setArDrop(false); }} className={`px-2 py-1.5 rounded-md text-[13px] font-bold ${ar === selectedAr ? "bg-[#d9ff00]/10 text-[#d9ff00]" : "text-white/50 hover:bg-white/5 hover:text-white"}`}>
                                         {ar}
                                     </button>
                                 ))}
                             </div>
                         </div>
                     )}
                 </div>
                 {/* Size (Resolution) */}
                 <div className="relative flex-[0.8]" ref={resDDRef}>
                     <button onClick={() => setResDrop(o => !o)} className="w-full flex items-center justify-center gap-2 bg-[#111] hover:bg-[#151515] rounded-xl py-2.5 transition-colors border border-white/[0.02]">
                         <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-white/50"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/></svg>
                         <span className="text-[13px] font-bold text-white/90">{selectedRes}</span>
                     </button>
                     {resDrop && (
                         <div className="absolute bottom-[calc(100%+8px)] left-0 w-[120px] bg-[#141414] rounded-xl border border-white/[0.08] shadow-2xl py-1 z-[100]">
                             <div className="grid grid-cols-1 gap-1 p-2">
                                 {RESOLUTIONS.map(res => (
                                     <button key={res} onClick={() => { setSelectedRes(res); setResDrop(false); }} className={`px-2 py-1.5 rounded-md text-[13px] font-bold ${res === selectedRes ? "bg-[#d9ff00]/10 text-[#d9ff00]" : "text-white/50 hover:bg-white/5 hover:text-white"}`}>
                                         {res}
                                     </button>
                                 ))}
                             </div>
                         </div>
                     )}
                 </div>
             </div>

             {/* Mega Generate button */}
             <button
                 onClick={handleGenerate}
                 disabled={generating || !prompt.trim()}
                 className="w-full relative flex items-center justify-center gap-3 py-4 px-6 rounded-xl text-[16px] font-black tracking-widest transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed group overflow-hidden"
                 style={{
                     background: (generating || !prompt.trim()) ? "rgba(255,255,255,0.06)" : "linear-gradient(135deg, #d9ff00 0%, #a3f500 100%)",
                     color: (generating || !prompt.trim()) ? "rgba(255,255,255,0.3)" : "black",
                     boxShadow: (generating || !prompt.trim()) ? "none" : "0 10px 30px -10px rgba(217, 255, 0, 0.4)"
                 }}
             >
                 {generating ? (
                 <div className="flex items-center justify-center w-full gap-3 font-semibold tracking-normal text-[14px]">
                     <span className="inline-block w-5 h-5 rounded-full border-[3px] border-current/30 border-t-current animate-spin" />
                     生成しています…
                 </div>
                 ) : (
                 <>
                     <span>G E N E R A T E</span>
                     <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className="opacity-40 group-hover:opacity-100 group-hover:translate-x-1 transition-all"><path d="M9.5 2 12 7l5 2.5L12 12l-2.5 5L7 12 2 9.5 7 7z"/><path d="M18 13l1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5 3-1.5z"/></svg>
                 </>
                 )}
             </button>
             
             <div className="mt-4 text-center">
                <div className="text-[11px] text-white/40 font-medium tracking-wide">
                   今月の生成枚数: <span className="text-white/80 font-bold ml-1 text-[13px]">{monthCount.toLocaleString()}</span> 枚
                </div>
             </div>
          </div>
        </div>

      </aside>

      {/* ═══════════════════ RIGHT MAIN AREA ════════════════════════════════ */}
      <main className="flex-1 flex flex-col overflow-hidden" style={{ background: "#0a0a0a" }}>

        {/* Feed Grid */}
        <div className="flex-1 overflow-y-auto px-6 pt-6 pb-6" style={{ scrollbarWidth: "thin", scrollbarColor: "rgba(255,255,255,0.08) transparent" }}>
          {history.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-4" style={{ color: "rgba(255,255,255,0.15)" }}>
              <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2">
                <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
              </svg>
              <div className="text-center">
                <p className="text-[13px] font-medium mb-1">まだ画像がありません</p>
                <p className="text-[11px]">左のパネルでプロンプトを入力して生成してください</p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              {history.map((group, gIdx) => (
                <div key={group.id ?? gIdx} className="p-4 rounded-3xl bg-[#111] border border-white/5">
                  <div className="flex items-start justify-between mb-4 px-2">
                    <div className="flex-1 pr-4">
                      <div className="text-[13px] text-white/70 leading-relaxed font-medium">
                        {group.prompt}
                      </div>
                      {group.negativePrompt && (
                        <div className="mt-1.5 flex items-start gap-1 text-[11px] font-medium text-red-400">
                          <span className="shrink-0 px-1 rounded-sm bg-red-400/10 uppercase tracking-widest text-[9px] mt-0.5">NEGA</span>
                          <span>{group.negativePrompt}</span>
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2 shrink-0">
                      {group.references && group.references.length > 0 && (
                        <button onClick={() => handleReuse(group, true)} className="shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all bg-[#d9ff00]/10 text-[#d9ff00] hover:bg-[#d9ff00]/20 flex items-center gap-1.5">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                          参照+プロンプト再利用
                        </button>
                      )}
                      <button onClick={() => handleReuse(group, false)} className="shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all bg-white/10 text-white hover:bg-white hover:text-black">
                        プロンプト再利用
                      </button>
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                    {group.images.map((img) => (
                      img.isGenerating ? (
                        <div key={img.id} className="relative w-full aspect-[4/3] rounded-xl bg-white/[0.02] flex items-center justify-center border border-white/[0.04] group/item overflow-hidden">
                          <span className="w-6 h-6 border-4 border-white/10 border-t-white/60 rounded-full animate-spin"></span>
                          <button onClick={() => handleDeleteImage(img.id)} className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 border border-white/10 backdrop-blur-md hover:bg-red-500 hover:border-red-400 text-white opacity-0 group-hover/item:opacity-100 transition-all z-10">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                          </button>
                        </div>
                      ) : img.isError ? (
                        <div key={img.id} className="relative w-full aspect-[4/3] rounded-xl bg-red-500/10 flex flex-col items-center justify-center border border-red-500/20 group/item p-4 text-center overflow-hidden">
                           <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-red-400/60 mb-2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                           <span className="text-[10px] text-red-400 font-bold mb-1 tracking-widest">GENERATION FAILED</span>
                           <p className="text-[10px] text-red-300/80 leading-snug line-clamp-4 px-2">{img.errorMessage}</p>
                           <button onClick={() => handleDeleteImage(img.id)} className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 border border-red-500/30 backdrop-blur-md hover:bg-red-500 hover:border-white/50 text-white opacity-0 group-hover/item:opacity-100 transition-all z-10">
                             <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                           </button>
                        </div>
                      ) : (
                        <div key={img.id} className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-black/40 border border-white/[0.04] group/item">
                           {img.url ? (
                           <img src={img.url} {...imgDisplayProps(img.url)} className="w-full h-full object-cover cursor-pointer transition-transform duration-500 group-hover/item:scale-105" onClick={() => setFullscreenUrl(img.url)} alt="" />
                           ) : (
                           <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-[10px] text-white/40">
                             画像 URL がありません
                           </div>
                           )}
                           
                           <div className="absolute top-2 right-2 opacity-0 group-hover/item:opacity-100 transition-opacity flex gap-2">
                               <button onClick={(e) => { e.stopPropagation(); dlImage(img.url, `gen-${img.id}.jpg`); }} className="p-1.5 rounded-lg bg-black/60 border border-white/10 backdrop-blur-md hover:bg-white/20 text-white">
                                 <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                               </button>
                               <button onClick={(e) => { e.stopPropagation(); handleDeleteImage(img.id); }} className="p-1.5 rounded-lg bg-black/60 border border-white/10 backdrop-blur-md hover:bg-red-500 hover:border-red-400 text-white">
                                 <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                               </button>
                           </div>
                           
                           <div className="absolute bottom-2 left-2 flex gap-1.5 pointer-events-none">
                              <div className="px-1.5 py-0.5 bg-black/60 backdrop-blur-md rounded flex items-center gap-1 border border-white/10">
                                  <span className="text-[9px] font-bold text-white/90">{img.resolution || group.resolution || "2K"}</span>
                              </div>
                           </div>
                        </div>
                      )
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Fullscreen modal */}
      {fullscreenUrl && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center" style={{ background: "rgba(0,0,0,0.95)", backdropFilter: "blur(12px)" }}
          onClick={() => setFullscreenUrl(null)}>
          <button onClick={e => { e.stopPropagation(); setFullscreenUrl(null); }}
            className="absolute top-5 right-5 p-2.5 rounded-full border border-white/10 text-white/70 hover:text-white hover:bg-white/10 transition-all flex items-center gap-2">
            <span className="text-[12px] font-bold tracking-wider">CLOSE</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
          <img src={fullscreenUrl} {...imgDisplayProps(fullscreenUrl)} alt="Preview"
            className="max-w-[95vw] max-h-[95vh] rounded-2xl shadow-2xl object-contain"
            onClick={e => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}

