/** Two periods of 300 in each half: moved by half its width, it looks the same. */
const CREST = 'M0 14 V7 q75 -12 150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 V14 Z'

/** The water in the drop area. Its level is the real percent; null: no upload, it is down and nothing moves. */
export function UploadWave({ percent }: { percent: number | null }) {
  return (
    <span className={`upload-wave${percent === null ? '' : ' upload-wave--on'}`} aria-hidden="true" data-testid="upload-wave">
      <span className="upload-wave__water" style={percent === null ? undefined : { transform: `translateY(${100 - percent}%)` }}>
        {['back', 'front'].map((side) => (
          <svg key={side} className={`upload-wave__crest upload-wave__crest--${side}`} viewBox="0 0 1200 14" preserveAspectRatio="none"><path d={CREST} /></svg>
        ))}
      </span>
    </span>
  )
}
