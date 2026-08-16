import React, { useMemo } from 'react';
import { MessageSquare, Star, Tags } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { useFilteredData } from '../../hooks/useFilteredData';

interface ReviewsTabProps {
  memberId: string;
}

const starClass = (filled: boolean) => filled ? 'text-amber-400 fill-amber-400' : 'text-muted-foreground/30';

export const ReviewsTab: React.FC<ReviewsTabProps> = ({ memberId }) => {
  const { clientReviews } = useAppData();
  const { filteredClients: clients } = useFilteredData();

  const reviews = useMemo(() =>
    (clientReviews || [])
      .filter(review => review.technicianId === memberId)
      .sort((a, b) => new Date(b.createdAt || '').getTime() - new Date(a.createdAt || '').getTime()),
    [clientReviews, memberId]
  );

  const avgRating = reviews.length ? reviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / reviews.length : 0;
  const distribution = [5, 4, 3, 2, 1].map(star => {
    const count = reviews.filter(review => review.rating === star).length;
    return { star, count, pct: reviews.length ? Math.round((count / reviews.length) * 100) : 0 };
  });

  const topTags = useMemo(() => {
    const counts: Record<string, number> = {};
    reviews.forEach(review => (review.tags || []).forEach(tag => { counts[tag] = (counts[tag] || 0) + 1; }));
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [reviews]);

  if (reviews.length === 0) {
    return (
      <div className="animate-in fade-in duration-300 rounded-lg border border-border bg-card p-8 text-center">
        <Star className="mx-auto h-10 w-10 text-muted-foreground" />
        <p className="mt-3 text-sm font-bold text-foreground">Nenhuma avaliação recebida</p>
        <p className="mt-1 text-xs text-muted-foreground">As avaliações dos clientes aparecerão aqui após atendimentos avaliados.</p>
      </div>
    );
  }

  return (
    <div className="animate-in fade-in duration-300 space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="grid gap-4 sm:grid-cols-[160px_1fr] sm:items-center">
          <div className="text-center">
            <p className="text-3xl font-bold text-foreground">{avgRating.toFixed(1)}</p>
            <div className="mt-1 flex justify-center gap-0.5">
              {[1, 2, 3, 4, 5].map(star => (
                <Star key={star} className={`h-4 w-4 ${starClass(star <= Math.round(avgRating))}`} />
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{reviews.length} avaliações</p>
          </div>
          <div className="space-y-2">
            {distribution.map(item => (
              <div key={item.star} className="grid grid-cols-[18px_1fr_32px] items-center gap-2 text-xs">
                <span className="text-muted-foreground">{item.star}</span>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-amber-400 transition-all" style={{ width: `${item.pct}%` }} />
                </div>
                <span className="text-right text-muted-foreground">{item.count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {topTags.length > 0 && (
        <div className="rounded-lg border border-border bg-card p-4">
          <h4 className="flex items-center gap-2 text-sm font-bold text-foreground"><Tags className="h-4 w-4 text-primary" /> Sinais frequentes</h4>
          <div className="mt-3 flex flex-wrap gap-2">
            {topTags.map(([tag, count]) => (
              <span key={tag} className="rounded-full border border-border bg-muted/20 px-3 py-1 text-xs font-bold text-muted-foreground">
                {tag} <span className="text-primary">{count}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <h4 className="flex items-center gap-2 text-sm font-bold text-foreground"><MessageSquare className="h-4 w-4 text-primary" /> Avaliações recentes</h4>
        {reviews.slice(0, 10).map(review => {
          const client = clients.find(item => item.id === review.clientId);
          return (
            <div key={review.id} className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-foreground">{client?.name || 'Cliente'}</p>
                  {review.createdAt && <p className="text-xs text-muted-foreground">{new Date(review.createdAt).toLocaleDateString('pt-BR')}</p>}
                </div>
                <div className="flex gap-0.5">
                  {[1, 2, 3, 4, 5].map(star => (
                    <Star key={star} className={`h-3.5 w-3.5 ${starClass(star <= review.rating)}`} />
                  ))}
                </div>
              </div>
              {review.comment && <p className="mt-3 text-sm text-muted-foreground">{review.comment}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
};
