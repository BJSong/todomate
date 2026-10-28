export function Cat({ sleeping = false }: { sleeping?: boolean }) {
  return (
    <svg
      viewBox="0 0 240 200"
      role="img"
      aria-label={sleeping ? "쉬고 있는 고양이 모디" : "고양이 모디"}
      className="cat"
    >
      <ellipse cx="120" cy="178" rx="77" ry="9" fill="#dedccf" />
      <path
        d="M48 146Q36 100 68 75L61 34L101 57Q123 50 145 58L181 34L177 81Q203 111 188 150Q177 177 120 176Q59 177 48 146Z"
        fill="#eee3ce"
        stroke="#575d4e"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M68 46L72 71L92 61M173 47L169 72L153 63" fill="#d9b9a4" />
      {sleeping ? (
        <path
          d="M79 108q12 11 24 0M139 108q12 11 24 0"
          fill="none"
          stroke="#575d4e"
          strokeWidth="4"
          strokeLinecap="round"
        />
      ) : (
        <g fill="#575d4e">
          <ellipse cx="92" cy="108" rx="4" ry="6" />
          <ellipse cx="151" cy="108" rx="4" ry="6" />
        </g>
      )}
      <path d="M116 120h10l-5 5z" fill="#b88f78" />
      <path
        d="M111 132q10 9 20 0M62 121l22 4M60 132l24-1M159 125l22-5M160 132l24 1"
        stroke="#575d4e"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <path d="M86 167v-15M150 167v-15" stroke="#c8bca6" strokeWidth="3" />
    </svg>
  );
}
