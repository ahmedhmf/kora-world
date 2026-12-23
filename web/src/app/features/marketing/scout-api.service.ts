import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { ScoutSettings, ScoutSnapshot } from './scout.model';

@Injectable({ providedIn: 'root' })
export class ScoutApiService {
  private readonly http = inject(HttpClient);
  private get url() {
    return (['localhost','127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:3000' : '/api') + '/marketing/scout';
  }
  snapshot() { return this.http.get<ScoutSnapshot>(this.url); }
  save(settings: ScoutSettings) { return this.http.put<ScoutSnapshot>(this.url + '/settings', settings); }
  run() { return this.http.post<{id: number}>(this.url + '/runs', {}); }
  importCandidate(id: number, input: {name: string; country: string}) {
    return this.http.post<{influencerId: number}>(this.url + '/candidates/' + id + '/import', input);
  }
  dismiss(id: number) { return this.http.post<{id:number}>(this.url + '/candidates/' + id + '/dismiss', {}); }
}
