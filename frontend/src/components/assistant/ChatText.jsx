// Muestra la respuesta de Scooby de forma legible aunque la IA mande formato markdown
// (**negrita**, - viñetas, # títulos). Todo se dibuja como elementos de React: nunca se inserta HTML.
const inline = (text) =>
  text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>
    }
    return part.replace(/\*([^*\s][^*]*)\*/g, '$1').replace(/`([^`]+)`/g, '$1')
  })

export default function ChatText({ text = '' }) {
  const lines = String(text).replace(/\r/g, '').split('\n')

  return (
    <div className="space-y-1.5">
      {lines.map((raw, i) => {
        const line = raw.trimEnd()
        if (!line.trim()) return <div key={i} className="h-1" />

        const heading = line.match(/^\s*#{1,6}\s+(.*)$/)
        if (heading) return <p key={i} className="font-bold">{inline(heading[1])}</p>

        const bullet = line.match(/^\s*[-*•]\s+(.*)$/)
        if (bullet) return <p key={i} className="pl-4 -indent-3">• {inline(bullet[1])}</p>

        const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/)
        if (numbered) return <p key={i} className="pl-5 -indent-4">{numbered[1]}. {inline(numbered[2])}</p>

        return <p key={i}>{inline(line)}</p>
      })}
    </div>
  )
}