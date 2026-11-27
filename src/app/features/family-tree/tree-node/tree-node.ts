import { Component, computed, inject, input, output } from '@angular/core';
import { FamilyService } from '../family.service';
import { Person } from '../person.model';
import { PersonCard } from '../person-card/person-card';

/** Zeigt eine Person (+ Partner) und darunter rekursiv alle Kinder. */
@Component({
  selector: 'app-tree-node',
  imports: [PersonCard],
  templateUrl: './tree-node.html',
  styleUrl: './tree-node.css',
})
export class TreeNode {
  private readonly family = inject(FamilyService);

  readonly person = input.required<Person>();
  /** Position unter den Geschwistern (1 = ganz links); nur gesetzt, wenn es mehrere Geschwister gibt */
  readonly nummer = input<number>();
  readonly gewaehlt = output<Person>();

  readonly partner = computed(() => this.family.partnerVon(this.person()));
  readonly kinder = computed(() => this.family.kinderVon(this.person()));
}
