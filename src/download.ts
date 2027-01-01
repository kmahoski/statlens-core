export function download(blob: Blob, filename: string) {
  const a = document.createElement('a')
  a.download = filename.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
  a.href = URL.createObjectURL(blob)
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
