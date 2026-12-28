/** Whether the globe can be drawn here at all; asked before its code is downloaded. */
let answer: boolean | null = null;
export function hasWebGL(): boolean {
  if (answer === null) {
    try { const gl = document.createElement('canvas').getContext('webgl2'); answer = !!gl; gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { answer = false; }
  }
  return answer;
}
