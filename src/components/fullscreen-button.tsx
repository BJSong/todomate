"use client";

import { useEffect, useState } from "react";

export function FullscreenButton({
  onError,
}: {
  onError: (message: string) => void;
}) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const sync = () => {
      setSupported(
        document.fullscreenEnabled !== false &&
          typeof document.documentElement.requestFullscreen === "function",
      );
      setFullscreen(document.fullscreenElement !== null);
    };
    const frame = requestAnimationFrame(sync);
    document.addEventListener("fullscreenchange", sync);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("fullscreenchange", sync);
    };
  }, []);

  async function toggle() {
    if (!supported || pending) return;
    setPending(true);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else
        await document.documentElement.requestFullscreen({
          navigationUI: "hide",
        });
    } catch {
      onError(
        "전체 화면으로 전환하지 못했어요. 브라우저에서 다시 시도해 주세요.",
      );
    } finally {
      setPending(false);
    }
  }

  const label = fullscreen ? "전체 화면 종료" : "전체 화면";
  return (
    <button
      type="button"
      className="fullscreen-button"
      onClick={() => void toggle()}
      disabled={!supported || pending}
      aria-pressed={fullscreen}
      aria-label={label}
      title={
        supported === false
          ? "이 브라우저는 전체 화면을 지원하지 않아요"
          : label
      }
    >
      <svg
        viewBox="0 0 24 24"
        width="19"
        height="19"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d={
            fullscreen
              ? "M8 3v5H3m13-5v5h5M3 16h5v5m13-5h-5v5"
              : "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"
          }
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>{fullscreen ? "화면 축소" : "전체 화면"}</span>
    </button>
  );
}
