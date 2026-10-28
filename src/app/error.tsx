"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="parent-panel">
      <h1>화면을 열지 못했어요.</h1>
      <p>저장된 기록은 지우지 않아요. 잠시 후 다시 시도해 주세요.</p>
      <button className="primary" onClick={reset}>
        다시 열기
      </button>
    </section>
  );
}
