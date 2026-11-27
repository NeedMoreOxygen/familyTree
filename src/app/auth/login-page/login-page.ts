import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../auth.service';
import { fehlerText } from '../../fehler-text';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule],
  templateUrl: './login-page.html',
  styleUrl: './login-page.css',
})
export class LoginPage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  readonly fehler = signal('');
  readonly laeuft = signal(false);
  readonly passwortSichtbar = signal(false);

  readonly anmeldeForm = this.fb.nonNullable.group({
    benutzername: ['', Validators.required],
    passwort: ['', Validators.required],
  });

  readonly einrichtenForm = this.fb.nonNullable.group({
    benutzername: ['', [Validators.required, Validators.pattern(/^[\p{L}\d._-]{3,40}$/u)]],
    anzeigename: ['', Validators.maxLength(60)],
    passwort: ['', [Validators.required, Validators.minLength(8)]],
    wiederholung: ['', Validators.required],
    code: [''],
  });

  async anmelden(): Promise<void> {
    if (this.anmeldeForm.invalid) {
      this.anmeldeForm.markAllAsTouched();
      return;
    }
    const { benutzername, passwort } = this.anmeldeForm.getRawValue();
    // Login-Name: Leerzeichen am Rand entfernen; Groß-/Kleinschreibung prüft der Server ohne Unterschied
    await this.ausfuehren(() => this.auth.anmelden(benutzername.trim(), passwort));
  }

  async einrichten(): Promise<void> {
    const w = this.einrichtenForm.getRawValue();
    const codeFehlt = this.auth.codeNoetig() && !w.code.trim();
    if (this.einrichtenForm.invalid || w.passwort !== w.wiederholung || codeFehlt) {
      this.einrichtenForm.markAllAsTouched();
      if (w.passwort !== w.wiederholung) this.fehler.set('Пароли не совпадают');
      else if (codeFehlt) this.fehler.set('Введите код установки');
      return;
    }
    await this.ausfuehren(() => this.auth.einrichten(w.benutzername, w.anzeigename, w.passwort, w.code.trim()));
  }

  private async ausfuehren(aktion: () => Promise<void>): Promise<void> {
    this.fehler.set('');
    this.laeuft.set(true);
    try {
      await aktion();
      await this.router.navigateByUrl('/');
    } catch (e) {
      this.fehler.set(fehlerText(e, 'Не удалось войти'));
    } finally {
      this.laeuft.set(false);
    }
  }
}
