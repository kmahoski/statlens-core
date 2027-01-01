// Charts come from the app's renderer. Validate the allowed, self-contained
// subset before embedding or shipping standalone files that can open in a tab.
const tags = new Set([
  'svg',
  'g',
  'title',
  'desc',
  'line',
  'rect',
  'circle',
  'ellipse',
  'path',
  'polygon',
  'polyline',
  'text',
  'tspan',
])
const ns = 'http://www.w3.org/2000/svg'

export function parseChart(source: string) {
  const invalid = new Error('The chart must be a self-contained StatLens SVG.')
  if (/<!DOCTYPE|<\?/i.test(source)) throw invalid
  const xml = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = xml.documentElement
  if (root.localName !== 'svg') throw invalid
  for (const element of xml.querySelectorAll('*')) {
    if (element.namespaceURI !== ns || !tags.has(element.localName)) throw invalid
    for (const { localName, value } of element.attributes) {
      if (/^(on|href|src|base)/i.test(localName)) throw invalid
      if (
        /^(style|fill|stroke|filter|mask|clip-path|marker.*|cursor)$/i.test(localName) &&
        /url\s*\(|@import|\\|\/\*/i.test(value)
      )
        throw invalid
    }
  }
  const width = Number(root.getAttribute('width'))
  const height = Number(root.getAttribute('height'))
  if (!(width > 0 && height > 0 && width <= 14400 && height <= 14400)) throw invalid
  return { element: root, xml: new XMLSerializer().serializeToString(root), width, height }
}

export type ParsedChart = ReturnType<typeof parseChart>

export async function raster(chart: ParsedChart): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([chart.xml], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    const scale = 3200 / Math.max(chart.width, chart.height)
    canvas.width = Math.max(1, Math.round(chart.width * scale))
    canvas.height = Math.max(1, Math.round(chart.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser could not create a chart image.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the chart as PNG.'))),
        'image/png',
      ),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function chartPNG(svg: string): Promise<Blob> {
  return raster(parseChart(svg))
}
