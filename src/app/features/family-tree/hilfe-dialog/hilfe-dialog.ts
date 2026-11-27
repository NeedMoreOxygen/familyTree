import { Component, output } from '@angular/core';
import { Lorbeer } from '../lorbeer/lorbeer';

/** Kurze Erklärung der Symbole und Bedienung. */
@Component({
  selector: 'app-hilfe-dialog',
  imports: [Lorbeer],
  templateUrl: './hilfe-dialog.html',
  styleUrl: './hilfe-dialog.css',
  host: { '(document:keydown.escape)': 'geschlossen.emit()' },
})
export class HilfeDialog {
  readonly geschlossen = output<void>();
}
