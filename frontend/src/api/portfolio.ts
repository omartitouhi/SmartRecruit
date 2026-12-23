import type { Portfolio, PublicPortfolio, ResumeTemplate } from '../types';
import { apiClient, isMocked } from './client';
import { mockPortfolioApi } from './mock/portfolio';

export interface PortfolioApi {
  /** BE-USER-07 ; un brouillon non publié tant que rien n'est enregistré. 404 sans profil. */
  mine(): Promise<Portfolio>;
  /** 409 si l'adresse est prise. */
  save(portfolio: Portfolio): Promise<Portfolio>;
  /** Sans compte ; 404 si inconnu ou non publié. */
  publicPage(slug: string): Promise<PublicPortfolio>;
  /** BE-USER-08 : CV en PDF tiré du profil enregistré. */
  resume(template: ResumeTemplate): Promise<Blob>;
}

export const httpPortfolioApi: PortfolioApi = {
  async mine() {
    return (await apiClient.get<Portfolio>('/users/candidates/me/portfolio')).data;
  },
  async save(portfolio) {
    return (await apiClient.put<Portfolio>('/users/candidates/me/portfolio', portfolio)).data;
  },
  async publicPage(slug) {
    return (await apiClient.get<PublicPortfolio>(`/users/portfolios/${encodeURIComponent(slug)}`)).data;
  },
  async resume(template) {
    return (await apiClient.get<Blob>('/users/candidates/me/resume.pdf', { params: { template }, responseType: 'blob' })).data;
  },
};

export const portfolioApi: PortfolioApi = isMocked('candidates') ? mockPortfolioApi : httpPortfolioApi;
