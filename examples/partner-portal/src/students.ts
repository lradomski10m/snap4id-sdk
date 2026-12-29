/** The demo's students. Your user accounts go here. */
export interface Student {
  id: string;
  name: string;
  course: string;
  /** What the course package says about the photo. */
  packageNote: string;
  /** Photos included when the package is sold. */
  photos: number;
  /** The office must approve each photo first. */
  needsApproval: boolean;
}

export const STUDENTS: readonly Student[] = [
  {
    id: 'anna',
    name: 'Anna Nowak',
    course: 'Kategoria B, pakiet Komplet',
    packageNote: 'W pakiecie: jedno zdjęcie do PKK.',
    photos: 1,
    needsApproval: false,
  },
  {
    id: 'jan',
    name: 'Jan Kowalski',
    course: 'Kategoria B, pakiet Podstawowy',
    packageNote: 'Pakiet nie obejmuje zdjęcia.',
    photos: 0,
    needsApproval: false,
  },
  {
    id: 'ola',
    name: 'Ola Wiśniewska',
    course: 'Kategoria B, pakiet Elastyczny',
    packageNote: 'Zdjęcie po akceptacji biura.',
    photos: 0,
    needsApproval: true,
  },
];

export const findStudent = (id: string | undefined): Student | undefined => STUDENTS.find((s) => s.id === id);
