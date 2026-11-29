"""
Tests for Assessment Management.

Covers models, services, API endpoints and the anti-cheat rules (integrity
warnings/lock, locked drafts/submit/client evaluation, draft revisions and the
integrity-event throttle).
"""

import uuid
from datetime import timedelta
from unittest import mock

from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from questions.models import Question, TestCase as QuestionTestCase
from submissions.models import CodeSubmission
from users.models import User

from . import views as assessment_views
from .models import (
    Assessment,
    AssessmentAnswerDraft,
    AssessmentAssignment,
    AssessmentIntegrityEvent,
    AssessmentQuestion,
    AssessmentResult,
    StudentBatch,
)
from .services import AssessmentService, AssignmentService


# --------------------------------------------------------------------------
# Fixture helpers
# --------------------------------------------------------------------------

def make_faculty(email='faculty@geetauniversity.edu.in', **extra):
    return User.objects.create_user(
        email=email,
        password='testpass123',
        first_name='John',
        last_name='Doe',
        role='faculty',
        is_faculty_approved=True,
        is_email_verified=True,
        **extra,
    )


def make_student(email='student@geetauniversity.edu.in', **extra):
    return User.objects.create_user(
        email=email,
        password='testpass123',
        role='student',
        is_email_verified=True,
        **extra,
    )


def make_question(faculty, title='Sum of Numbers', **extra):
    fields = dict(
        title=title,
        description='Find sum',
        input_format='N numbers',
        output_format='Sum',
        constraints='1 <= N <= 100',
        sample_input='1 2 3',
        sample_output='6',
        difficulty=Question.Difficulty.EASY,
        total_marks=10,
        time_limit_seconds=60,
        memory_limit_mb=128,
        status=Question.Status.ACTIVE,
        created_by=faculty,
    )
    fields.update(extra)
    return Question.objects.create(**fields)


def make_assessment(faculty, start_offset=timedelta(hours=1),
                    length=timedelta(hours=2), **extra):
    now = timezone.now()
    fields = dict(
        title='Test Assessment',
        description='Test your skills',
        start_time=now + start_offset,
        end_time=now + start_offset + length,
        duration_minutes=120,
        created_by=faculty,
    )
    fields.update(extra)
    return Assessment.objects.create(**fields)


# --------------------------------------------------------------------------
# Models
# --------------------------------------------------------------------------

class AssessmentModelTests(TestCase):
    """Tests for Assessment model."""

    def setUp(self):
        self.faculty = make_faculty()

    def test_assessment_creation(self):
        assessment = make_assessment(self.faculty, title='Python Basics')

        self.assertEqual(assessment.title, 'Python Basics')
        self.assertEqual(assessment.status, Assessment.Status.DRAFT)
        self.assertFalse(assessment.is_published)
        self.assertTrue(assessment.is_open_to_all_students)
        self.assertEqual(assessment.total_marks, 0)

    def test_assessment_is_open(self):
        future = make_assessment(self.faculty)
        current = make_assessment(
            self.faculty, title='Now', start_offset=timedelta(minutes=-5)
        )

        self.assertFalse(future.is_open)
        self.assertTrue(current.is_open)

    def test_assessment_question_count(self):
        assessment = make_assessment(self.faculty)
        self.assertEqual(assessment.assessment_questions.count(), 0)

    def test_end_must_be_after_start(self):
        now = timezone.now()
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Assessment.objects.create(
                    title='Bad window',
                    start_time=now,
                    end_time=now - timedelta(hours=1),
                    duration_minutes=60,
                    created_by=self.faculty,
                )


class AssessmentQuestionModelTests(TestCase):
    """Tests for AssessmentQuestion model."""

    def setUp(self):
        self.faculty = make_faculty()
        self.question = make_question(self.faculty)
        self.assessment = make_assessment(self.faculty)

    def test_assessment_question_creation(self):
        aq = AssessmentQuestion.objects.create(
            assessment=self.assessment,
            question=self.question,
            order=1,
            marks=10,
        )

        self.assertEqual(aq.marks, 10)
        self.assertEqual(aq.order, 1)
        self.assertEqual(self.assessment.assessment_questions.count(), 1)


class AssessmentAssignmentModelTests(TestCase):
    """Tests for AssessmentAssignment model."""

    def setUp(self):
        self.faculty = make_faculty()
        self.student = make_student()
        self.assessment = make_assessment(self.faculty, is_published=True)

    def test_assignment_creation(self):
        assignment = AssessmentAssignment.objects.create(
            assessment=self.assessment,
            student=self.student,
        )

        self.assertEqual(assignment.status, AssessmentAssignment.Status.ASSIGNED)
        self.assertEqual(assignment.integrity_warning_count, 0)
        self.assertFalse(assignment.is_flagged_cheating)

    def test_assignment_can_start_timing_check(self):
        assignment = AssessmentAssignment.objects.create(
            assessment=self.assessment,
            student=self.student,
        )
        # Cannot start before the assessment window opens.
        self.assertFalse(assignment.can_start())

    def test_assignment_mark_started(self):
        open_assessment = make_assessment(
            self.faculty, title='Open', start_offset=timedelta(minutes=-5),
            is_published=True,
        )
        assignment = AssessmentAssignment.objects.create(
            assessment=open_assessment,
            student=self.student,
        )

        assignment.mark_started()

        self.assertEqual(assignment.status, AssessmentAssignment.Status.STARTED)
        self.assertIsNotNone(assignment.started_at)

    def test_assignment_mark_started_before_window_raises(self):
        assignment = AssessmentAssignment.objects.create(
            assessment=self.assessment,
            student=self.student,
        )
        with self.assertRaises(ValueError):
            assignment.mark_started()

    def test_assignment_mark_submitted(self):
        assignment = AssessmentAssignment.objects.create(
            assessment=self.assessment,
            student=self.student,
            status=AssessmentAssignment.Status.STARTED,
        )

        assignment.mark_submitted()

        self.assertEqual(assignment.status, AssessmentAssignment.Status.SUBMITTED)
        self.assertIsNotNone(assignment.submitted_at)


class StudentBatchModelTests(TestCase):
    """Tests for StudentBatch model."""

    def setUp(self):
        self.student1 = make_student('student1@geetauniversity.edu.in')
        self.student2 = make_student('student2@geetauniversity.edu.in')

    def test_batch_creation(self):
        batch = StudentBatch.objects.create(
            name='CSE 2024', department='Computer Science', year=2
        )
        self.assertEqual(batch.name, 'CSE 2024')
        self.assertEqual(batch.year, 2)

    def test_batch_add_students(self):
        batch = StudentBatch.objects.create(
            name='CSE 2024', department='Computer Science', year=2
        )
        batch.students.add(self.student1, self.student2)
        self.assertEqual(batch.students.count(), 2)


# --------------------------------------------------------------------------
# Services
# --------------------------------------------------------------------------

class AssessmentServiceTests(TestCase):
    """Tests for AssessmentService."""

    def setUp(self):
        now = timezone.now()
        self.start_time = now + timedelta(hours=1)
        self.end_time = self.start_time + timedelta(hours=2)

    def test_validate_assessment_timing(self):
        errors = AssessmentService.validate_assessment_timing(
            self.start_time, self.end_time, 120
        )
        self.assertEqual(len(errors), 0)

        errors = AssessmentService.validate_assessment_timing(
            self.end_time, self.start_time, 120
        )
        self.assertGreater(len(errors), 0)

    def test_validate_marks_configuration(self):
        self.assertEqual(
            len(AssessmentService.validate_marks_configuration(100, 60, 100)), 0
        )
        self.assertGreater(
            len(AssessmentService.validate_marks_configuration(100, 120, 100)), 0
        )
        self.assertGreater(
            len(AssessmentService.validate_marks_configuration(100, 60, 80)), 0
        )


class AssignmentServiceTests(TestCase):
    """Tests for AssignmentService."""

    def setUp(self):
        self.faculty = make_faculty()
        self.student1 = make_student('student1@geetauniversity.edu.in')
        self.student2 = make_student('student2@geetauniversity.edu.in')
        self.assessment = make_assessment(
            self.faculty, is_published=True, total_marks=100
        )

    def test_create_assignments_individual(self):
        assignments = AssignmentService.create_assignments(
            self.assessment,
            student_ids=[str(self.student1.id), str(self.student2.id)],
        )

        self.assertEqual(len(assignments), 2)
        self.assertTrue(
            AssessmentAssignment.objects.filter(
                assessment=self.assessment, student=self.student1
            ).exists()
        )

    def test_create_assignments_is_idempotent(self):
        AssignmentService.create_assignments(
            self.assessment, student_ids=[str(self.student1.id)]
        )
        again = AssignmentService.create_assignments(
            self.assessment, student_ids=[str(self.student1.id)]
        )
        self.assertEqual(again, [])
        self.assertEqual(
            AssessmentAssignment.objects.filter(assessment=self.assessment).count(), 1
        )

    def test_create_assignments_batch(self):
        batch = StudentBatch.objects.create(name='Test Batch', year=2)
        batch.students.add(self.student1, self.student2)

        assignments = AssignmentService.create_assignments(
            self.assessment, batch_ids=[str(batch.id)]
        )
        self.assertEqual(len(assignments), 2)

    def test_evaluate_assignment(self):
        assignment = AssessmentAssignment.objects.create(
            assessment=self.assessment,
            student=self.student1,
            status=AssessmentAssignment.Status.SUBMITTED,
            submitted_at=timezone.now(),
        )

        AssignmentService.evaluate_assignment(
            assignment, marks_obtained=75, feedback='Good job'
        )

        assignment.refresh_from_db()
        self.assertEqual(assignment.status, AssessmentAssignment.Status.GRADED)
        result = AssessmentResult.objects.get(
            assessment=self.assessment, student=self.student1
        )
        self.assertEqual(result.total_marks_obtained, 75)
        self.assertAlmostEqual(result.percentage, 75.0)
        self.assertEqual(result.feedback, 'Good job')

    def test_evaluate_unsubmitted_assignment_raises(self):
        assignment = AssessmentAssignment.objects.create(
            assessment=self.assessment, student=self.student1
        )
        with self.assertRaises(ValueError):
            AssignmentService.evaluate_assignment(assignment, marks_obtained=10)


# --------------------------------------------------------------------------
# API
# --------------------------------------------------------------------------

class AssessmentAPITests(APITestCase):
    """Tests for Assessment API endpoints."""

    def setUp(self):
        self.client = APIClient()
        self.faculty = make_faculty()
        self.student = make_student()

    def test_create_assessment(self):
        question = make_question(self.faculty)
        self.client.force_authenticate(self.faculty)
        now = timezone.now()
        data = {
            'title': 'Python Basics',
            'description': 'Test Python skills',
            'start_time': (now + timedelta(hours=1)).isoformat(),
            'end_time': (now + timedelta(hours=3)).isoformat(),
            'duration_minutes': 120,
            'questions': [{'question': str(question.id), 'marks': 25}],
        }

        response = self.client.post('/api/assessments/assessments/', data, format='json')

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertIn('assessment', response.data)
        assessment = Assessment.objects.get(title='Python Basics')
        self.assertEqual(assessment.total_marks, 25)
        self.assertEqual(assessment.assessment_questions.count(), 1)

    def test_create_assessment_requires_questions(self):
        self.client.force_authenticate(self.faculty)
        now = timezone.now()
        response = self.client.post('/api/assessments/assessments/', {
            'title': 'Empty',
            'start_time': (now + timedelta(hours=1)).isoformat(),
            'end_time': (now + timedelta(hours=3)).isoformat(),
            'duration_minutes': 120,
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_student_cannot_create_assessment(self):
        self.client.force_authenticate(self.student)
        response = self.client.post('/api/assessments/assessments/', {}, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_list_assessments_faculty(self):
        make_assessment(self.faculty)
        self.client.force_authenticate(self.faculty)

        response = self.client.get('/api/assessments/assessments/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data['results']), 1)

    def test_list_assessments_student(self):
        make_assessment(self.faculty, is_published=True)
        make_assessment(self.faculty, title='Unpublished draft')
        self.client.force_authenticate(self.student)

        response = self.client.get('/api/assessments/assessments/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data['results']), 1)

    def test_publish_assessment(self):
        assessment = make_assessment(self.faculty)
        AssessmentQuestion.objects.create(
            assessment=assessment, question=make_question(self.faculty), marks=100
        )
        self.client.force_authenticate(self.faculty)

        response = self.client.post(
            f'/api/assessments/assessments/{assessment.id}/publish/'
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        assessment.refresh_from_db()
        self.assertTrue(assessment.is_published)
        self.assertEqual(assessment.status, Assessment.Status.ACTIVE)
        self.assertIsNotNone(assessment.published_at)

    def test_assign_assessment(self):
        assessment = make_assessment(
            self.faculty, is_published=True, is_open_to_all_students=False
        )
        self.client.force_authenticate(self.faculty)

        response = self.client.post(
            f'/api/assessments/assessments/{assessment.id}/assign/',
            {'student_ids': [str(self.student.id)]},
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['created_count'], 1)
        self.assertTrue(
            AssessmentAssignment.objects.filter(
                assessment=assessment, student=self.student
            ).exists()
        )

    def test_assign_unpublished_assessment_rejected(self):
        assessment = make_assessment(self.faculty)
        self.client.force_authenticate(self.faculty)
        response = self.client.post(
            f'/api/assessments/assessments/{assessment.id}/assign/',
            {'student_ids': [str(self.student.id)]},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class AssessmentAssignmentAPITests(APITestCase):
    """Tests for AssessmentAssignment API endpoints."""

    def setUp(self):
        self.client = APIClient()
        self.faculty = make_faculty()
        self.student = make_student()
        self.assessment = make_assessment(self.faculty, is_published=True)
        self.assignment = AssessmentAssignment.objects.create(
            assessment=self.assessment, student=self.student
        )

    def test_list_assignments_student(self):
        self.client.force_authenticate(self.student)
        response = self.client.get('/api/assessments/assignments/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data['results']), 1)

    def test_list_assignments_faculty(self):
        self.client.force_authenticate(self.faculty)
        response = self.client.get('/api/assessments/assignments/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data['results']), 1)


# --------------------------------------------------------------------------
# Anti-cheat rules
# --------------------------------------------------------------------------

class AntiCheatTestBase(APITestCase):
    """An in-progress assignment with one question that has one test case."""

    def setUp(self):
        cache.clear()  # scoped throttles keep their history in the cache
        self.client = APIClient()
        self.faculty = make_faculty()
        self.student = make_student()
        self.question = make_question(self.faculty)
        self.test_case = QuestionTestCase.objects.create(
            question=self.question,
            input='1 2 3',
            expected_output='6',
            is_sample=True,
            marks=10,
            order=1,
        )
        self.assessment = make_assessment(
            self.faculty,
            start_offset=timedelta(minutes=-10),
            is_published=True,
            status=Assessment.Status.ACTIVE,
        )
        self.assessment_question = AssessmentQuestion.objects.create(
            assessment=self.assessment, question=self.question, order=1, marks=10
        )
        self.assignment = AssessmentAssignment.objects.create(
            assessment=self.assessment,
            student=self.student,
            status=AssessmentAssignment.Status.STARTED,
            started_at=timezone.now() - timedelta(minutes=5),
        )
        self.client.force_authenticate(self.student)

    def tearDown(self):
        cache.clear()

    # URLs -----------------------------------------------------------------
    @property
    def base(self):
        return f'/api/assessments/assignments/{self.assignment.id}'

    def report(self, reason='tab_hidden', **extra):
        return self.client.post(
            f'{self.base}/integrity-event/',
            {'reason': reason, 'event_id': str(uuid.uuid4()), **extra},
            format='json',
        )

    def save_draft(self, source_code, **extra):
        return self.client.put(
            f'{self.base}/drafts/',
            {
                'question_id': str(self.assessment_question.id),
                'source_code': source_code,
                **extra,
            },
            format='json',
        )

    def lock(self):
        for _ in range(assessment_views.MAX_INTEGRITY_WARNINGS + 1):
            self.report()
        self.assignment.refresh_from_db()
        self.assertTrue(self.assignment.is_flagged_cheating)


class IntegrityWarningLockTests(AntiCheatTestBase):
    """MAX_INTEGRITY_WARNINGS = 2: two warnings, the third rule break locks."""

    def test_max_integrity_warnings_is_two(self):
        self.assertEqual(assessment_views.MAX_INTEGRITY_WARNINGS, 2)

    def test_two_warnings_then_third_event_locks(self):
        first = self.report()
        self.assertEqual(first.status_code, status.HTTP_200_OK, first.data)
        self.assertEqual(first.data['outcome'], AssessmentIntegrityEvent.Outcome.WARNING)
        self.assertFalse(first.data['locked'])
        self.assertEqual(first.data['integrity_warning_count'], 1)

        second = self.report(reason='window_blur')
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        self.assertEqual(second.data['outcome'], AssessmentIntegrityEvent.Outcome.WARNING)
        self.assertFalse(second.data['locked'])
        self.assertEqual(second.data['integrity_warning_count'], 2)
        self.assignment.refresh_from_db()
        self.assertFalse(self.assignment.is_flagged_cheating)

        third = self.report(reason='split_screen')
        self.assertEqual(third.status_code, status.HTTP_200_OK)
        self.assertEqual(third.data['outcome'], AssessmentIntegrityEvent.Outcome.LOCKED)
        self.assertTrue(third.data['locked'])

        self.assignment.refresh_from_db()
        self.assertTrue(self.assignment.is_flagged_cheating)
        self.assertEqual(self.assignment.cheating_flag_reason, 'split_screen')
        self.assertIsNotNone(self.assignment.cheating_flagged_at)
        self.assertEqual(
            AssessmentIntegrityEvent.objects.filter(assignment=self.assignment).count(), 3
        )

    def test_replayed_event_id_is_not_counted_twice(self):
        event_id = str(uuid.uuid4())
        for _ in range(2):
            response = self.client.post(
                f'{self.base}/integrity-event/',
                {'reason': 'tab_hidden', 'event_id': event_id},
                format='json',
            )
            self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.integrity_warning_count, 1)

    def test_fullscreen_exit_is_ignored(self):
        response = self.report(reason='fullscreen_exit')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['ignored'])
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.integrity_warning_count, 0)

    def test_unknown_reason_rejected(self):
        response = self.report(reason='not-a-reason')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_other_student_cannot_report(self):
        other = make_student('other@geetauniversity.edu.in')
        self.client.force_authenticate(other)
        response = self.report()
        # The assignment is outside the other student's queryset.
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


class LockedAssignmentTests(AntiCheatTestBase):
    """Once locked, drafts, final submit and late client results are refused."""

    def test_draft_save_refused_when_locked(self):
        self.assertEqual(self.save_draft('int main(){}').status_code, status.HTTP_200_OK)
        self.lock()

        response = self.save_draft('int main(){return 1;}')

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(response.data.get('locked'))
        draft = AssessmentAnswerDraft.objects.get(assignment=self.assignment)
        self.assertEqual(draft.source_code, 'int main(){}')

    def test_final_submit_refused_when_locked(self):
        self.lock()

        response = self.client.post(f'{self.base}/submit/')

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(
            response.data.get('code') == 'locked' or response.data.get('locked') is True,
            response.data,
        )
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.status, AssessmentAssignment.Status.STARTED)

    def _create_client_evaluation(self):
        return self.client.post('/api/submissions/client-evaluations/', {
            'client_submission_id': str(uuid.uuid4()),
            'assignment_id': str(self.assignment.id),
            'question_id': str(self.assessment_question.id),
            'source_code': '#include <stdio.h>\nint main(){printf("6");return 0;}',
            'runner_type': CodeSubmission.RunnerType.WEB_WASM,
            'runner_version': 'test-1',
        }, format='json')

    def _post_compile_error_results(self, submission_id):
        return self.client.post(
            f'/api/submissions/client-evaluations/{submission_id}/results/',
            {
                'compilation': {
                    'status': 'error', 'duration_ms': 5, 'diagnostics': 'error: x',
                },
                'test_results': [],
            },
            format='json',
        )

    def test_client_evaluation_create_refused_when_locked(self):
        self.lock()
        response = self._create_client_evaluation()
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('locked', response.data['detail'])
        self.assertFalse(CodeSubmission.objects.filter(assignment=self.assignment).exists())

    def test_client_results_refused_for_submission_created_after_lock(self):
        self.lock()
        # Simulate a pending submission that slipped in after the lock.
        from submissions.client_evaluation import build_case_snapshot
        submission = CodeSubmission.objects.create(
            assignment=self.assignment,
            question=self.assessment_question,
            student=self.student,
            source_code='int main(){}',
            language='c',
            status=CodeSubmission.Status.PENDING,
            runner_type=CodeSubmission.RunnerType.WEB_WASM,
            runner_version='test-1',
            client_submission_id=uuid.uuid4(),
            client_test_cases_snapshot=build_case_snapshot(self.assessment_question),
        )
        self.assertGreaterEqual(submission.created_at, self.assignment.cheating_flagged_at)

        response = self._post_compile_error_results(submission.id)

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        submission.refresh_from_db()
        self.assertEqual(submission.status, CodeSubmission.Status.PENDING)

    def test_client_results_accepted_for_submission_created_before_lock(self):
        created = self._create_client_evaluation()
        self.assertEqual(created.status_code, status.HTTP_201_CREATED, created.data)
        self.lock()

        response = self._post_compile_error_results(created.data['submission_id'])

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        submission = CodeSubmission.objects.get(id=created.data['submission_id'])
        self.assertEqual(submission.verdict, CodeSubmission.Verdict.COMPILATION_ERROR)


class DraftRevisionTests(AntiCheatTestBase):
    """Draft autosave uses revisions to stop a stale window overwriting code."""

    def test_revision_increments_on_each_save(self):
        first = self.save_draft('v1')
        self.assertEqual(first.status_code, status.HTTP_200_OK, first.data)
        self.assertEqual(first.data['revision'], 1)

        second = self.save_draft('v2', base_revision=1)
        self.assertEqual(second.status_code, status.HTTP_200_OK, second.data)
        self.assertEqual(second.data['revision'], 2)
        self.assertEqual(second.data['source_code'], 'v2')

    def test_stale_base_revision_returns_409(self):
        self.save_draft('v1')
        self.save_draft('v2', base_revision=1)

        stale = self.save_draft('stale overwrite', base_revision=1)

        self.assertEqual(stale.status_code, status.HTTP_409_CONFLICT)
        self.assertTrue(stale.data['conflict'])
        self.assertEqual(stale.data['draft']['revision'], 2)
        self.assertEqual(stale.data['draft']['source_code'], 'v2')
        draft = AssessmentAnswerDraft.objects.get(assignment=self.assignment)
        self.assertEqual(draft.source_code, 'v2')
        self.assertEqual(draft.revision, 2)

    def test_first_save_with_nonzero_base_revision_conflicts(self):
        response = self.save_draft('v1', base_revision=3)
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.assertIsNone(response.data['draft'])

    def test_save_without_base_revision_still_works(self):
        """Older clients do not send base_revision; their saves still apply."""
        self.save_draft('v1')
        self.save_draft('v2', base_revision=1)

        response = self.save_draft('legacy client')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['revision'], 3)
        self.assertEqual(response.data['source_code'], 'legacy client')

    def test_concurrent_first_save_integrity_error_returns_409(self):
        """Two first saves race: the loser hits the unique constraint -> 409."""
        self.save_draft('winner')
        empty_lookup = mock.MagicMock()
        empty_lookup.filter.return_value.first.return_value = None

        with mock.patch.object(
            AssessmentAnswerDraft.objects, 'select_for_update',
            return_value=empty_lookup,
        ):
            response = self.save_draft('loser')

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT, response.data)
        self.assertTrue(response.data['conflict'])
        self.assertEqual(response.data['draft']['source_code'], 'winner')
        self.assertEqual(
            AssessmentAnswerDraft.objects.filter(assignment=self.assignment).count(), 1
        )

    def test_get_drafts_returns_revision(self):
        self.save_draft('v1')
        response = self.client.get(f'{self.base}/drafts/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['drafts'][0]['revision'], 1)


class IntegrityEventThrottleTests(AntiCheatTestBase):
    """The integrity_event throttle scope allows 30 reports per minute."""

    def test_integrity_event_scope_rate(self):
        rates = settings.REST_FRAMEWORK['DEFAULT_THROTTLE_RATES']
        self.assertEqual(rates['integrity_event'], '30/minute')

    def test_integrity_event_throttled_after_30_requests(self):
        # fullscreen_exit is accepted and ignored, so it does not lock the
        # attempt but still counts against the throttle.
        for _ in range(30):
            response = self.report(reason='fullscreen_exit')
            self.assertEqual(response.status_code, status.HTTP_200_OK)
        response = self.report(reason='fullscreen_exit')
        self.assertEqual(response.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
