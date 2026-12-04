import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Card } from '../types';

export function CardView({ card, dim = false, dragging = false }: { card: Card; dim?: boolean; dragging?: boolean }) {
  const overdue = card.dueDate && new Date(card.dueDate) < new Date();
  return (
    <div className={`kcard${dim ? ' dim' : ''}${dragging ? ' dragging' : ''}`}>
      <div>{card.title}</div>
      <div className="kcard-meta">
        {card.description && <span title="Has a description">≡</span>}
        {card.dueDate && (
          <span className={overdue ? 'due overdue' : 'due'}>
            {new Date(card.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
          </span>
        )}
      </div>
    </div>
  );
}

export default function CardItem({
  card,
  canEdit,
  dim,
  onOpen,
}: {
  card: Card;
  canEdit: boolean;
  dim: boolean;
  onOpen: (card: Card) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    disabled: !canEdit,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.35 : 1 }}
      {...attributes}
      {...listeners}
      onClick={() => onOpen(card)}
    >
      <CardView card={card} dim={dim} />
    </div>
  );
}
