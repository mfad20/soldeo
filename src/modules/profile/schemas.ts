import { z } from 'zod';

const name = (label: string) => z.string().trim().min(1, `${label} est obligatoire.`).max(60, `${label} : 60 caractères au plus.`);

export const profileSchema = z.object({
  first_name: name('Le prénom'),
  last_name: z.string().trim().max(60, 'Le nom : 60 caractères au plus.'),
});
export type ProfileForm = z.infer<typeof profileSchema>;
