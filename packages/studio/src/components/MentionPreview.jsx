"use client";

/**
 * プロンプト内の @image1 @image2 を色分け表示（プレビュー行）
 */
export function MentionPreview({ text, className = "" }) {
  if (!text?.trim()) return null;
  const parts = text.split(/(@image\d+)/gi);
  return (
    <div
      className={`text-[12px] leading-relaxed text-white/50 font-mono px-1 py-2 rounded-lg bg-black/30 border border-white/[0.04] ${className}`}
    >
      {parts.map((part, i) => {
        if (/^@image\d+$/i.test(part)) {
          return (
            <span key={i} className="text-[#d9ff00] font-semibold bg-[#d9ff00]/10 px-0.5 rounded">
              {part}
            </span>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </div>
  );
}
