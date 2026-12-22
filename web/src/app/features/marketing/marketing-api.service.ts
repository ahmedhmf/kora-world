import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Influencer, InfluencerInput, InfluencerPage } from './influencer.model';

@Injectable({ providedIn: 'root' })
export class MarketingApiService {
  private readonly http = inject(HttpClient);
  private get url(): string {
    const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    return (local ? 'http://localhost:3000' : '/api') + '/marketing/influencers';
  }

  list(params: Record<string, string>) {
    return this.http.get<InfluencerPage>(this.url, { params });
  }

  get(id: number) {
    return this.http.get<Influencer>(`${this.url}/${id}`);
  }

  create(dto: InfluencerInput) {
    return this.http.post<Influencer>(this.url, dto);
  }

  update(id: number, dto: InfluencerInput) {
    return this.http.put<Influencer>(`${this.url}/${id}`, dto);
  }

  remove(id: number) {
    return this.http.delete<void>(`${this.url}/${id}`);
  }
}
