import { PaymentStatus, Prisma, PrismaClient } from '@prisma/client';

import { calcTotals } from '@app/api/invoices/utils';

import { formatMoney } from '@utils/money';

type Db = Prisma.TransactionClient | PrismaClient;

type RowKey = {
	familyId: string;
	programId: string;
	year: number;
	month: number;
};

type ScholarshipMonths = {
	studentId: string;
	startMonth: Date;
	endMonth: Date | null;
};

// A long scholarship updates many months, so allow a little more time
export const TX_OPTIONS = { timeout: 20000 };

const NOTE_PREFIX = 'Scholarship applied:';

const round2 = (value: number) => Math.round(value * 100) / 100;

const monthIndex = (date: Date) =>
	date.getUTCFullYear() * 12 + date.getUTCMonth();

/** The months a scholarship covers, as year * 12 + month index. */
const coveredMonths = ({ startMonth, endMonth }: ScholarshipMonths) => {
	const first = monthIndex(startMonth);
	const last = endMonth ? Math.max(monthIndex(endMonth), first) : first;

	return Array.from({ length: last - first + 1 }, (_, index) => first + index);
};

/** One month's share; the last month takes any rounding difference. */
const shareFor = (amount: number, months: number[], index: number) => {
	const share = round2(amount / months.length);

	return index === months[months.length - 1]
		? round2(amount - share * (months.length - 1))
		: share;
};

const statusFor = (totalDue: number, totalPaid: number): PaymentStatus => {
	if (totalDue <= 0 && totalPaid <= 0) return 'NA';

	if (totalPaid >= totalDue) return 'PAID';

	return totalPaid > 0 ? 'PARTIAL' : 'UNPAID';
};

// The money goes on the row of the student's first program
const firstProgramInclude = {
	select: {
		firstName: true,
		lastName: true,
		familyId: true,
		programs: {
			select: { programId: true },
			orderBy: { createdAt: 'asc' as const },
			take: 1,
		},
	},
};

/** The family payment rows (one per covered month) a scholarship touches. */
export const rowKeysFor = async (
	db: Db,
	scholarship: ScholarshipMonths,
): Promise<RowKey[]> => {
	const student = await db.students.findUnique({
		where: { id: scholarship.studentId },
		...firstProgramInclude,
	});

	const programId = student?.programs[0]?.programId;

	if (!student || !programId) return [];

	return coveredMonths(scholarship).map((index) => ({
		familyId: student.familyId,
		programId,
		year: Math.floor(index / 12),
		month: (index % 12) + 1,
	}));
};

/**
 * Sets a family payment row's scholarship money to what the scholarships
 * covering that month add up to. Only the scholarship part changes, so it is
 * safe to run again; other payments on the row stay as they are.
 */
export const syncScholarshipRow = async (db: Db, key: RowKey) => {
	const row = await db.monthlyInvoices.findUnique({
		where: { familyId_programId_year_month: key },
	});

	if (!row) return;

	const index = key.year * 12 + key.month - 1;

	const scholarships = await db.scholarships.findMany({
		where: {
			applyMonthly: true,
			startMonth: { lte: new Date(Date.UTC(key.year, key.month - 1, 1)) },
			student: { familyId: key.familyId },
		},
		include: { student: firstProgramInclude },
		orderBy: { createdAt: 'asc' },
	});

	const parts = scholarships
		.filter(
			(item) =>
				item.student.programs[0]?.programId === key.programId &&
				coveredMonths(item).includes(index),
		)
		.map((item) => ({
			amount: shareFor(
				Number(item.amountReceived),
				coveredMonths(item),
				index,
			),
			text: `${item.student.firstName} ${item.student.lastName} from ${
				item.donorName?.trim() || 'an anonymous donor'
			}`,
		}));

	const target = round2(parts.reduce((sum, item) => sum + item.amount, 0));
	const previous = Number(row.scholarshipPaid);
	const delta = round2(target - previous);

	const note =
		target > 0
			? `${NOTE_PREFIX} ${parts
					.map((item) => `${formatMoney(item.amount)} for ${item.text}`)
					.join('; ')}.`
			: null;

	const otherNotes = (row.notes || '')
		.split('\n')
		.filter((line) => line && !line.startsWith(NOTE_PREFIX));
	const notes = [...otherNotes, ...(note ? [note] : [])].join('\n') || null;

	if (delta === 0 && notes === (row.notes || null)) return;

	// A free family owes nothing, so the scholarship becomes the amount due
	const familyProgram = await db.familyPrograms.findUnique({
		where: {
			familyId_programId: {
				familyId: key.familyId,
				programId: key.programId,
			},
		},
		select: { monthlyFee: true },
	});
	const isFreeFamily = Number(familyProgram?.monthlyFee ?? 0) <= 0;

	const fees = {
		registrationFee: Number(row.registrationFee),
		tuitionFee: Math.max(
			Number(row.tuitionFee) + (isFreeFamily ? delta : 0),
			0,
		),
		bookFee: Number(row.bookFee),
		paidRegistrationFee: Number(row.paidRegistrationFee),
		paidTuitionFee: Math.max(Number(row.paidTuitionFee) + delta, 0),
		paidBookFee: Number(row.paidBookFee),
		extraPaid: Number(row.extraPaid),
	};

	const totals = calcTotals(fees);

	let { payMethod } = row;

	if (target > 0 && (payMethod === 'NA' || payMethod === 'FREE')) {
		payMethod = 'OTHER';
	} else if (target === 0 && payMethod === 'OTHER' && totals.totalPaid <= 0) {
		payMethod = isFreeFamily ? 'FREE' : 'NA';
	}

	await db.monthlyInvoices.update({
		where: { id: row.id },
		data: {
			...fees,
			...totals,
			scholarshipPaid: target,
			payMethod,
			paymentStatus: statusFor(totals.totalDue, totals.totalPaid),
			notes,
		},
	});
};

export const syncScholarshipRows = async (db: Db, keys: RowKey[]) => {
	const seen = new Set<string>();

	for (const key of keys) {
		const id = `${key.familyId}:${key.programId}:${key.year}:${key.month}`;

		if (seen.has(id)) continue;

		seen.add(id);
		await syncScholarshipRow(db, key);
	}
};

/** Applies every scholarship covering a month to that month's rows. */
export const syncScholarshipMonth = async (
	db: Db,
	year: number,
	month: number,
) => {
	const monthStart = new Date(Date.UTC(year, month - 1, 1));
	const index = monthIndex(monthStart);

	const scholarships = await db.scholarships.findMany({
		where: { applyMonthly: true, startMonth: { lte: monthStart } },
		select: { studentId: true, startMonth: true, endMonth: true },
	});

	const keys: RowKey[] = [];

	for (const item of scholarships) {
		if (!coveredMonths(item).includes(index)) continue;

		const rows = await rowKeysFor(db, item);

		keys.push(
			...rows.filter((row) => row.year === year && row.month === month),
		);
	}

	await syncScholarshipRows(db, keys);
};

/** Applies every scholarship to all the months it covers. */
export const syncAllScholarships = async (db: Db) => {
	const scholarships = await db.scholarships.findMany({
		where: { applyMonthly: true },
		select: { studentId: true, startMonth: true, endMonth: true },
	});

	const keys: RowKey[] = [];

	for (const item of scholarships) keys.push(...(await rowKeysFor(db, item)));

	await syncScholarshipRows(db, keys);

	return { rows: new Set(keys.map((key) => JSON.stringify(key))).size };
};
