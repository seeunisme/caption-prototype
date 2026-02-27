export default function CaptionStage({
  tokens,
  isInterim,
  showLeadingEllipsis,
  fallbackStyle,
}) {
  const minSize = 28
  const maxSize = 64
  const midSize = (minSize + maxSize) / 2

  const hasText = tokens.length > 0

  return (
    <div className="caption-stage">
      <div className="caption-guides">
        {/* Ceiling — top of max-size text area */}
        <div className="caption-guide" style={{ top: `calc(50% - ${maxSize * 0.6}px)` }}>
          <span className="caption-guide-label">CAPTION CEILING ({maxSize}px)</span>
          <span className="caption-guide-line caption-guide-solid" />
        </div>

        {/* Dashed size markers inside the area */}
        <div className="caption-guide" style={{ top: `calc(50% - ${midSize * 0.6}px)` }}>
          <span className="caption-guide-label">MID ({midSize}px)</span>
          <span className="caption-guide-line caption-guide-dashed" />
        </div>
        <div className="caption-guide" style={{ top: `calc(50% - ${minSize * 0.6}px)` }}>
          <span className="caption-guide-label">MIN ({minSize}px)</span>
          <span className="caption-guide-line caption-guide-dashed" />
        </div>

        {/* Center — no label, full-width */}
        <div className="caption-guide" style={{ top: '50%' }}>
          <span className="caption-guide-line caption-guide-center" />
        </div>

        {/* Floor — bottom of max-size text area */}
        <div className="caption-guide" style={{ top: `calc(50% + ${maxSize * 0.6}px)` }}>
          <span className="caption-guide-label">CAPTION FLOOR</span>
          <span className="caption-guide-line caption-guide-solid" />
        </div>
      </div>
      {hasText ? (
        <div className="caption-line">
          {showLeadingEllipsis && <span className="caption-ellipsis">... </span>}
          {tokens.map((token, idx) => (
            <span
              key={token.id}
              className="caption-token"
              style={{
                color: token.color,
                fontWeight: token.wght,
                fontVariationSettings: `"wght" ${token.wght}`,
                fontSize: `${token.fontSizePx}px`,
                letterSpacing: `${token.letterSpacingEm}em`,
              }}
            >
              {token.text}
              {idx < tokens.length - 1 ? '\u00A0' : ''}
            </span>
          ))}
          {isInterim && <span className="caption-interim-marker">·</span>}
        </div>
      ) : (
        <div
          className="caption-line caption-placeholder"
          style={{ ...fallbackStyle, opacity: 0.3 }}
        >
          Speak to see captions…
        </div>
      )}
    </div>
  )
}
