"use client";

import { MentionPreview } from "./MentionPreview.jsx";

/**
 * Freepik 風: ヒーロー余白 + 巨大角丸プロンプト + 一体型 Generate（Step 1）
 * Step 2: generating 時スケルトン / referenceSlot・@image プレビュー
 */

export default function HeroPromptWorkspace({
  prompt,
  onPromptChange,
  onInput,
  textareaRef,
  placeholder,
  uploadSlot,
  referenceSlot,
  footerLeftControls,
  advancedSlot,
  onGenerate,
  generating,
  generateError,
}) {
  const showMentionPreview = /\B@image\d+/i.test(prompt || "");
  return (
    <section className="w-full px-4 md:px-8 pt-10 pb-8 md:pt-16 md:pb-12">
      {/* ヒーロー見出し — 余白多め */}
      <div className="max-w-4xl mx-auto text-center mb-8 md:mb-12">
        <p className="text-[11px] md:text-xs font-semibold tracking-[0.2em] text-white/35 uppercase mb-3">
          Image generation
        </p>
        <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight leading-[1.15]">
          思いついたことを、
          <span className="text-white/90"> 言葉にするだけ</span>
        </h1>
        <p className="mt-4 text-sm md:text-base text-white/45 max-w-xl mx-auto leading-relaxed">
          詳しい説明ほど、意図に近い画像が得られます。下の欄にそのまま入力してください。
        </p>
      </div>

      {/* 巨大入力カード */}
      <div className="max-w-4xl mx-auto w-full">
        <div
          className="
            rounded-[1.75rem] md:rounded-[2rem]
            border border-white/[0.08]
            bg-gradient-to-b from-[#121212] to-[#0a0a0a]
            shadow-[0_24px_80px_-20px_rgba(0,0,0,0.85)]
            overflow-hidden
            ring-1 ring-white/[0.04]
          "
        >
          {/* 入力エリア */}
          <div className="p-4 md:p-6 lg:p-8 flex flex-col gap-3">
            {referenceSlot}
            <div className="flex gap-3 md:gap-4 items-start">
              {uploadSlot && (
                <div className="shrink-0 pt-1">{uploadSlot}</div>
              )}
              <div className="flex-1 min-w-0 flex flex-col gap-2">
                <label className="sr-only">Prompt</label>
                <textarea
                  ref={textareaRef}
                  value={prompt}
                  onChange={onPromptChange}
                  onInput={onInput}
                  placeholder={placeholder}
                  rows={5}
                  className="
                    w-full min-h-[140px] md:min-h-[168px] max-h-[min(50vh,420px)]
                    bg-transparent text-[15px] md:text-base leading-relaxed
                    text-white/95 placeholder:text-white/25
                    focus:outline-none focus:ring-0 resize-y
                    custom-scrollbar
                  "
                />
                {showMentionPreview && <MentionPreview text={prompt} />}
              </div>
            </div>
          </div>

          {/* フッター: 設定 + Generate */}
          <div className="border-t border-white/[0.06] bg-black/20 px-4 md:px-6 lg:px-8 py-4 md:py-5">
            <div className="flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-6">
              <div className="flex flex-1 flex-wrap items-center gap-2 min-w-0">
                {footerLeftControls}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0 lg:ml-auto">
                {advancedSlot != null && advancedSlot}
                <button
                  type="button"
                  onClick={onGenerate}
                  disabled={generating}
                  className="
                    inline-flex items-center justify-center gap-2
                    min-h-[48px] px-8 rounded-2xl font-semibold text-[15px]
                    bg-[#d9ff00] text-black
                    hover:bg-[#e8ff4d] active:scale-[0.98]
                    disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100
                    shadow-[0_8px_32px_-8px_rgba(217,255,0,0.45)]
                    transition-all duration-200
                    w-full sm:w-auto min-w-[160px]
                  "
                >
                  {generating ? (
                    <>
                      <span
                        className="inline-block h-4 w-4 border-2 border-black/30 border-t-black rounded-full animate-spin"
                        aria-hidden
                      />
                      生成中…
                    </>
                  ) : generateError ? (
                    <span className="truncate max-w-[200px] sm:max-w-[240px]" title={generateError}>
                      再試行
                    </span>
                  ) : (
                    <>生成する</>
                  )}
                </button>
              </div>
            </div>

            {generateError && !generating && (
              <p className="mt-3 text-xs text-red-400/90 leading-snug pl-0 md:pl-1">
                {generateError}
              </p>
            )}
          </div>
        </div>

        <p className="mt-4 text-center text-[11px] text-white/25">
          アスペクト比やモデルは上のチップから。追加オプションは「詳細設定」内。
        </p>

        {/* Step 2: 生成待ちスケルトン（プレビュー枠） */}
        {generating && (
          <div className="mt-10 max-w-4xl mx-auto w-full px-1">
            <p className="text-[11px] font-medium text-white/35 text-center mb-3 tracking-wide">
              画像を生成しています…
            </p>
            <div
              className="
                relative rounded-[1.5rem] overflow-hidden border border-white/[0.08]
                aspect-[16/9] max-h-[min(42vh,380px)] bg-[#080808]
                shadow-[0_20px_60px_-24px_rgba(0,0,0,0.9)]
              "
            >
              <div className="absolute inset-0 skeleton-shimmer opacity-90" />
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="flex flex-col items-center gap-2">
                  <span className="inline-block h-8 w-8 border-2 border-[#d9ff00]/25 border-t-[#d9ff00] rounded-full animate-spin" />
                  <span className="text-xs text-white/35">しばらくお待ちください</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
