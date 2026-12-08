// Import from a spreadsheet, and export everything as a backup.
import { setData } from '../store.js';
import { api } from '../api.js';
import { esc } from '../format.js';
import { icons, toast, setBusy } from '../ui.js';
import { readImportFile, buildExport } from '../importer.js';

let pending = null; // the file that was read, waiting for "Import"

function reportHtml(report) {
  const parts = [];
  parts.push(`<li><b>${report.dogsCreated}</b> new dog${report.dogsCreated === 1 ? '' : 's'} added</li>`);
  parts.push(`<li><b>${report.dogsUpdated}</b> existing dog${report.dogsUpdated === 1 ? '' : 's'} updated</li>`);
  if (report.parentsAdded.length) parts.push(`<li><b>${report.parentsAdded.length}</b> parent${report.parentsAdded.length === 1 ? '' : 's'} added with just a name (fill in their details later): ${report.parentsAdded.slice(0, 30).map((p) => esc(p.name)).join(', ')}${report.parentsAdded.length > 30 ? '…' : ''}</li>`);
  parts.push(`<li><b>${report.linksSet}</b> sire/dam link${report.linksSet === 1 ? '' : 's'} set</li>`);
  if (report.titlesCreated || report.titlesUpdated) parts.push(`<li><b>${report.titlesCreated}</b> title${report.titlesCreated === 1 ? '' : 's'} added, <b>${report.titlesUpdated}</b> updated</li>`);
  const issue = (x) => `<li><span class="muted">${esc(x.sheet || 'Dogs')} row ${x.row}:</span> ${esc(x.message)}</li>`;
  return `
    <ul class="report">${parts.join('')}</ul>
    ${report.errors.length ? `<h3 class="bad">Rows that need attention (${report.errors.length})</h3><ul class="issues">${report.errors.map(issue).join('')}</ul>` : ''}
    ${report.warnings.length ? `<h3 class="warn">Notes (${report.warnings.length})</h3><ul class="issues">${report.warnings.map(issue).join('')}</ul>` : ''}`;
}

export function renderData(container) {
  document.title = 'Import & export – Pedigree';
  container.innerHTML = `
    <div class="view-data">
      <div class="toolbar"><h1 class="page-title">Import &amp; export</h1></div>
      <div class="cards">
        <section class="card">
          <h2>${icons.upload} Import a spreadsheet</h2>
          <p>Use the <b>Pedigree Import Template</b> layout: a <b>Dogs</b> tab (and optionally a <b>Titles</b> tab). Save it as <b>.xlsx</b> or <b>.csv</b>.</p>
          <ul class="tight">
            <li>Dogs already in the database (same registered name) are updated. Blank cells leave what's there alone.</li>
            <li>Sires and dams are matched by registered name. A parent that isn't found is added with just its name.</li>
            <li>Titles are abbreviations separated by commas, such as <code>GCHB, CH, CGC</code>.</li>
          </ul>
          <label class="file-drop">
            <input type="file" id="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv">
            <span>${icons.upload}<span class="file-label">Choose a file…</span></span>
          </label>
          <div class="import-preview"></div>
        </section>
        <section class="card">
          <h2>${icons.download} Export / back up</h2>
          <p>Download every dog and title as a spreadsheet in the same layout as the import template. Keep a copy as a backup, or edit it and import it again.</p>
          <button type="button" class="btn primary" data-export>${icons.download}<span>Download spreadsheet</span></button>
        </section>
      </div>
    </div>`;

  const preview = container.querySelector('.import-preview');
  const fileInput = container.querySelector('#file');
  const label = container.querySelector('.file-label');

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    pending = null;
    preview.innerHTML = '';
    if (!file) return;
    label.textContent = file.name;
    preview.innerHTML = '<p class="muted"><span class="spinner"></span> Reading the file…</p>';
    try {
      const data = await readImportFile(file);
      const samples = data.dogs.filter((d) => /^sample\s/i.test(String(d.registered_name || '').trim()));
      pending = data;
      preview.innerHTML = `
        <div class="preview-box">
          <p>Found <b>${data.dogs.length}</b> dog row${data.dogs.length === 1 ? '' : 's'}${data.titles.length ? ` and <b>${data.titles.length}</b> title row${data.titles.length === 1 ? '' : 's'}` : ''} in <b>${esc(file.name)}</b>.</p>
          ${data.dogs.length ? `<p class="muted small">First rows: ${data.dogs.slice(0, 4).map((d) => esc(d.registered_name || '(no name)')).join(' · ')}${data.dogs.length > 4 ? ' …' : ''}</p>` : ''}
          ${samples.length ? `<label class="chk"><input type="checkbox" id="skip-samples" checked> Leave out the ${samples.length} sample row${samples.length === 1 ? '' : 's'} (names starting with "Sample")</label>` : ''}
          ${data.titles.length ? '<label class="chk"><input type="checkbox" id="use-titles" checked> Also update the title list from the Titles tab</label>' : ''}
          <div class="row-gap"><button type="button" class="btn primary" data-import>Import</button><button type="button" class="btn" data-cancel>Cancel</button></div>
        </div>`;
    } catch (err) {
      preview.innerHTML = `<p class="form-error">${esc(err.message)}</p>`;
    }
  });

  container.onclick = async (e) => {
    if (e.target.closest('[data-cancel]')) {
      pending = null;
      preview.innerHTML = '';
      fileInput.value = '';
      label.textContent = 'Choose a file…';
      return;
    }
    const importBtn = e.target.closest('[data-import]');
    if (importBtn && pending) {
      const skip = container.querySelector('#skip-samples')?.checked;
      const useTitles = container.querySelector('#use-titles')?.checked ?? false;
      const dogs = skip ? pending.dogs.filter((d) => !/^sample\s/i.test(String(d.registered_name || '').trim())) : pending.dogs;
      const titles = useTitles ? pending.titles : [];
      if (!dogs.length && !titles.length) { toast('There are no rows left to import.', 'error'); return; }
      setBusy(importBtn, true, 'Importing');
      try {
        const { report } = await api('POST', '/api/import', { dogs, titles });
        const fresh = await api('GET', '/api/bootstrap');
        setData(fresh);
        pending = null;
        fileInput.value = '';
        label.textContent = 'Choose a file…';
        preview.innerHTML = `<div class="preview-box done"><h3>Import finished</h3>${reportHtml(report)}<p><a class="btn" href="#/dogs">Go to the dog list</a></p></div>`;
        toast('Import finished.');
      } catch (err) {
        setBusy(importBtn, false);
        toast(err.message, 'error');
      }
      return;
    }
    const exportBtn = e.target.closest('[data-export]');
    if (exportBtn) {
      try {
        const { bytes, filename, count } = buildExport();
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        toast(`Exported ${count} dog${count === 1 ? '' : 's'}.`);
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  };
}
