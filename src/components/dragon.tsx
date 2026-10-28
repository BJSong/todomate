export function Dragon({
  sleeping = false,
  name = "나의 용",
}: {
  sleeping?: boolean;
  name?: string;
}) {
  return (
    <div
      className={`dragon-egg ${sleeping ? "sleeping" : ""}`}
      role="img"
      aria-label={`${name}의 알, 둥지에서 ${sleeping ? "조용히 쉬고 있어요" : "기다리고 있어요"}`}
    />
  );
}
