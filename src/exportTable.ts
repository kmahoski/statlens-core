// Keep row labels and explanations on the left across preview, PDF and Markdown.
export function alignRight(header: string, column: number) {
  return column > 0 && !['Metric', 'Unavailable reason', 'Right edge'].includes(header)
}
