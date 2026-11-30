import { ZodError } from 'zod/v4';

import { AuthRequest, ParamsRequest } from '@app/api/types/common';
import { catchZodError } from '@app/api/utils/catchZodError';
import {
	internalServerError,
	notFound,
	success,
} from '@app/api/utils/response';
import { withStaff } from '@app/api/utils/withStaff';

import { createClient } from '@helpers/prisma/server';

import { rowKeysFor, syncScholarshipRows, TX_OPTIONS } from '../applying';
import { ScholarshipSchema } from '../types';
import {
	mapScholarship,
	scholarshipInclude,
	toScholarshipData,
} from '../utils';

const update = async (
	request: AuthRequest,
	{ params }: ParamsRequest<{ id: string }>,
) => {
	try {
		const { id } = await params;
		const payload = ScholarshipSchema.parse(await request.json());

		const prisma = createClient();

		const existing = await prisma.scholarships.findUnique({ where: { id } });

		if (!existing) return notFound('Scholarship not found');

		// The months before and after the edit are worked out again
		const scholarship = await prisma.$transaction(async (tx) => {
			const before = await rowKeysFor(tx, existing);

			const updated = await tx.scholarships.update({
				where: { id },
				data: toScholarshipData(payload),
				include: scholarshipInclude,
			});

			await syncScholarshipRows(tx, [
				...before,
				...(await rowKeysFor(tx, updated)),
			]);

			return updated;
		}, TX_OPTIONS);

		return success(mapScholarship(scholarship));
	} catch (error) {
		console.log('Update scholarship error', error);

		if (error instanceof ZodError) return catchZodError(error);

		return internalServerError();
	}
};

const remove = async (
	_: AuthRequest,
	{ params }: ParamsRequest<{ id: string }>,
) => {
	const { id } = await params;

	const prisma = createClient();

	const existing = await prisma.scholarships.findUnique({ where: { id } });

	if (!existing) return notFound('Scholarship not found');

	// Its money comes off the months it covered
	await prisma.$transaction(async (tx) => {
		const before = await rowKeysFor(tx, existing);

		await tx.scholarships.delete({ where: { id } });
		await syncScholarshipRows(tx, before);
	}, TX_OPTIONS);

	return success({ id });
};

export const PATCH = withStaff(update);
export const DELETE = withStaff(remove);
