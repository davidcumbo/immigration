import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import api from '../../lib/api';

export const APPOINTMENT_KEYS = {
  all: ['appointments'] as const,
  lists: () => [...APPOINTMENT_KEYS.all, 'list'] as const,
  list: (status: string) => [...APPOINTMENT_KEYS.lists(), { status }] as const,
};

export function useAppointments(status = 'all') {
  return useQuery({
    queryKey: APPOINTMENT_KEYS.list(status),
    queryFn: async () => {
      const { data } = await api.get('/appointments', { params: { status } });
      return data;
    },
  });
}

// MESSAGES (Infinite Scroll Optimization)
export const MESSAGE_KEYS = {
  all: ['messages'] as const,
  chat: (chatId: string) => [...MESSAGE_KEYS.all, chatId] as const,
};

export function useChatMessages(chatId: string) {
  return useInfiniteQuery({
    queryKey: MESSAGE_KEYS.chat(chatId),
    queryFn: async ({ pageParam = 1 }) => {
      const { data } = await api.get(`/messages/${chatId}`, {
        params: { page: pageParam },
      });
      return data;
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) => lastPage.nextPage || undefined,
    enabled: !!chatId,
  });
}
