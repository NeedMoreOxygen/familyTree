import { Component, inject, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService, ROLLEN_TEXT } from '../auth.service';
import { fehlerText } from '../../fehler-text';

/** Eigenes Passwort ändern (Benutzerverwaltung: eigene Seite /verwaltung). */
@Component({
  selector: 'app-konto-dialog',
  imports: [ReactiveFormsModule],
  templateUrl: './konto-dialog.html',
  styleUrl: './konto-dialog.css',
  host: { '(document:keydown.escape)': 'geschlossen.emit()' },
})
export class KontoDialog {
  protected readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);

  readonly geschlossen = output<void>();

  protected readonly rollenText = ROLLEN_TEXT;
  readonly meldung = signal<{ text: string; fehler?: boolean } | undefined>(undefined);
  readonly beschaeftigt = signal(false);

  readonly passwortForm = this.fb.nonNullable.group({
    alt: ['', Validators.required],
    neu: ['', [Validators.required, Validators.minLength(8)]],
    wiederholung: ['', Validators.required],
  });

  async passwortAendern(): Promise<void> {
    const w = this.passwortForm.getRawValue();
    if (this.passwortForm.invalid || w.neu !== w.wiederholung) {
      this.passwortForm.markAllAsTouched();
      if (w.neu !== w.wiederholung) this.meldung.set({ text: 'Новые пароли не совпадают', fehler: true });
      return;
    }
    await this.ausfuehren(async () => {
      await this.auth.passwortAendern(w.alt, w.neu);
      this.passwortForm.reset();
      return 'Пароль изменён. На других устройствах нужно войти заново.';
    });
  }

  private async ausfuehren(aktion: () => Promise<string>): Promise<void> {
    this.beschaeftigt.set(true);
    this.meldung.set(undefined);
    try {
      this.meldung.set({ text: await aktion() });
    } catch (e) {
      this.meldung.set({ text: fehlerText(e, 'Ошибка'), fehler: true });
    } finally {
      this.beschaeftigt.set(false);
    }
  }
}
