export function initPicker(input: HTMLInputElement, onFile: (f: File) => void): void {
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.value = ''; // picking the same file again must fire change
    if (f) onFile(f);
  });
}

export function initDrop(onFile: (f: File) => void): void {
  addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
  addEventListener('drop', (e) => {
    e.preventDefault();
    document.body.classList.remove('dragging');
    for (const f of e.dataTransfer?.files ?? []) onFile(f);
  });
}
