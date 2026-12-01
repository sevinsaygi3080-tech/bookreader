import * as pdfjsLib from '../../libs/pdf.mjs';
window.pdfjsLib = pdfjsLib;
// Legacy build worker yolu (app:// şeması)
pdfjsLib.GlobalWorkerOptions.workerSrc = '../../libs/pdf.worker.mjs';
