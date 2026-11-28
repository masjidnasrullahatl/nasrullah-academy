'use client';

import { useSearchParams } from 'next/navigation';

import { Suspense, useRef, useState } from 'react';

import dayjs from 'dayjs';

import { useScholarshipStatement } from '@hooks/react-query/scholarships/useScholarshipStatement';

import { formatMoney } from '@utils/money';

const cell = {
	border: '1px solid #ccc',
	padding: '6px 8px',
	textAlign: 'left' as const,
	fontSize: 13,
};

const headCell = { ...cell, background: '#f1f3f5', fontWeight: 600 };

const buttonStyle = {
	padding: '8px 16px',
	background: '#2f9e44',
	color: '#fff',
	border: 0,
	borderRadius: 4,
	cursor: 'pointer',
	fontSize: 14,
};

// PDF tools load only when Download is clicked
const HTML2CANVAS_URL =
	'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
const JSPDF_URL =
	'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';

/* eslint-disable no-unused-vars */
type PdfDocument = {
	internal: { pageSize: { getWidth: () => number; getHeight: () => number } };
	addImage: (
		image: string,
		format: string,
		x: number,
		y: number,
		width: number,
		height: number,
	) => void;
	addPage: () => void;
	save: (fileName: string) => void;
};

type PdfWindow = {
	html2canvas: (
		element: HTMLElement,
		options: { scale: number; backgroundColor: string },
	) => Promise<HTMLCanvasElement>;
	jspdf: {
		jsPDF: new (options: { unit: string; format: string }) => PdfDocument;
	};
};
/* eslint-enable no-unused-vars */

const loadScript = (src: string) =>
	new Promise<void>((resolve, reject) => {
		if (document.querySelector(`script[src="${src}"]`)) {
			resolve();

			return;
		}

		const script = document.createElement('script');
		script.src = src;
		script.onload = () => resolve();
		script.onerror = () => reject(new Error(`Could not load ${src}`));
		document.body.appendChild(script);
	});

const monthName = (value: string) =>
	dayjs(value.slice(0, 10)).format('MMMM YYYY');

const Statement = () => {
	const searchParams = useSearchParams();

	const year = Number(searchParams.get('year')) || undefined;
	const month = Number(searchParams.get('month')) || undefined;
	const donor = searchParams.get('donor') || '';
	const familyId = searchParams.get('familyId') || '';

	const { data, isLoading, error } = useScholarshipStatement({
		year,
		month,
		donor,
		familyId,
	});

	const pageRef = useRef<HTMLDivElement>(null);
	const [isDownloading, setIsDownloading] = useState(false);

	// Save the statement as a PDF file (letter size, one page per 11 inches)
	const handleDownload = async () => {
		if (!pageRef.current || !year || !month) return;

		setIsDownloading(true);

		try {
			await loadScript(HTML2CANVAS_URL);
			await loadScript(JSPDF_URL);

			const pdfWindow = window as unknown as PdfWindow;
			const canvas = await pdfWindow.html2canvas(pageRef.current, {
				scale: 2,
				backgroundColor: '#ffffff',
			});

			const pdf = new pdfWindow.jspdf.jsPDF({ unit: 'pt', format: 'letter' });
			const pageWidth = pdf.internal.pageSize.getWidth();
			const pageHeight = pdf.internal.pageSize.getHeight();
			const imageHeight = (canvas.height * pageWidth) / canvas.width;
			const image = canvas.toDataURL('image/jpeg', 0.92);

			let offset = 0;
			pdf.addImage(image, 'JPEG', 0, offset, pageWidth, imageHeight);

			while (imageHeight + offset > pageHeight) {
				offset -= pageHeight;
				pdf.addPage();
				pdf.addImage(image, 'JPEG', 0, offset, pageWidth, imageHeight);
			}

			const family = familyId ? data?.students[0]?.familyName : '';
			const name = [
				'Scholarship Statement',
				donor,
				family,
				dayjs(new Date(year, month - 1, 1)).format('MMMM YYYY'),
			]
				.filter(Boolean)
				.join(' - ');

			pdf.save(`${name}.pdf`);
		} catch {
			window.alert('Could not create the PDF. Use Print and choose Save as PDF.');
		} finally {
			setIsDownloading(false);
		}
	};

	if (!year || !month || !donor) {
		return <p>Open this statement from Finance, Scholarships.</p>;
	}

	if (isLoading) return <p>Loading...</p>;

	if (error || !data) {
		return <p>Could not load the statement: {error?.message}</p>;
	}

	const period = dayjs(new Date(year, month - 1, 1)).format('MMMM YYYY');
	const total = data.students.reduce(
		(sum, item) => sum + item.appliedThisMonth,
		0,
	);

	return (
		<div ref={pageRef} style={{ maxWidth: 760, margin: '0 auto', padding: 32 }}>
			<style>{`
				@media print {
					.no-print { display: none !important; }
					@page { margin: 16mm; }
				}
				body { background: #fff; color: #222; }
			`}</style>

			<div
				className="no-print"
				data-html2canvas-ignore="true"
				style={{
					display: 'flex',
					justifyContent: 'flex-end',
					gap: 8,
					marginBottom: 16,
				}}
			>
				<button
					type="button"
					onClick={handleDownload}
					disabled={isDownloading}
					style={{
						...buttonStyle,
						background: '#fff',
						color: '#2f9e44',
						border: '1px solid #2f9e44',
					}}
				>
					{isDownloading ? 'Preparing...' : 'Download'}
				</button>
				<button
					type="button"
					onClick={() => window.print()}
					style={buttonStyle}
				>
					Print
				</button>
			</div>

			<div
				style={{
					borderBottom: '3px solid #2f9e44',
					paddingBottom: 12,
					marginBottom: 20,
					display: 'flex',
					alignItems: 'center',
					gap: 16,
				}}
			>
				<img
					src="/images/masjid-logo.png"
					alt="Masjid Nasrullah"
					style={{ height: 80, width: 'auto' }}
				/>
				<div>
					<div style={{ fontSize: 22, fontWeight: 700 }}>
						Nasrullah Academy
					</div>
					<div style={{ fontSize: 13, color: '#555' }}>
						Masjid Nasrullah · Lawrenceville, GA · 470-253-9391
					</div>
				</div>
			</div>

			<h1 style={{ fontSize: 24, margin: '0 0 4px' }}>
				Scholarship Statement
			</h1>
			<div style={{ fontSize: 15, marginBottom: 20 }}>
				<div>
					<b>Month:</b> {period}
				</div>
				<div>
					<b>Donor:</b> {donor}
				</div>
				{familyId && data.students[0] && (
					<div>
						<b>Family:</b> {data.students[0].familyName}
					</div>
				)}
				<div>
					<b>Issued:</b> {dayjs().format('MMMM D, YYYY')}
				</div>
			</div>

			{data.students.length === 0 ? (
				<p>No scholarships from this donor cover {period}.</p>
			) : (
				<>
					<p style={{ fontSize: 14, lineHeight: 1.5 }}>
						This statement confirms that the scholarship gift from{' '}
						<b>{donor}</b> was applied to the tuition of the following{' '}
						{data.students.length === 1 ? 'student' : 'students'} at
						Nasrullah Academy for <b>{period}</b>.
					</p>

					<table
						style={{
							width: '100%',
							borderCollapse: 'collapse',
							marginBottom: 20,
						}}
					>
						<thead>
							<tr>
								<th style={headCell}>Student</th>
								<th style={headCell}>Family</th>
								<th style={headCell}>Program</th>
								<th style={headCell}>Scholarship covers</th>
								<th style={{ ...headCell, textAlign: 'right' }}>
									Applied for {dayjs(new Date(year, month - 1, 1)).format('MMMM')}
								</th>
							</tr>
						</thead>
						<tbody>
							{data.students.map((item) => {
								const first = monthName(item.startMonth);
								const last = item.endMonth ? monthName(item.endMonth) : first;

								return (
									<tr key={item.id}>
										<td style={cell}>{item.studentName}</td>
										<td style={cell}>{item.familyName}</td>
										<td style={cell}>{item.programs.join(', ') || '-'}</td>
										<td style={cell}>
											{first === last ? first : `${first} to ${last}`}
										</td>
										<td style={{ ...cell, textAlign: 'right' }}>
											{formatMoney(item.appliedThisMonth)}
										</td>
									</tr>
								);
							})}
							<tr>
								<td style={{ ...headCell }} colSpan={4}>
									Total applied for {period}
								</td>
								<td style={{ ...headCell, textAlign: 'right' }}>
									{formatMoney(total)}
								</td>
							</tr>
						</tbody>
					</table>
				</>
			)}

			<p style={{ fontSize: 14, lineHeight: 1.5 }}>
				JazakAllahu khairan for supporting the education of our students. May
				Allah accept it from you.
			</p>

			<div style={{ marginTop: 32, fontSize: 14, lineHeight: 1.5 }}>
				<div style={{ fontWeight: 700 }}>Masjid Nasrullah</div>
				<div>Administration</div>
			</div>
		</div>
	);
};

export default function ScholarshipStatementPage() {
	return (
		<>
			<title>Scholarship Statement | Nasrullah Academy</title>
			<Suspense fallback={<p>Loading...</p>}>
				<Statement />
			</Suspense>
		</>
	);
}
