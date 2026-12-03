import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

from ai_inspector.agent import ChatMessageRequest, CreateChatRequest
from ai_inspector.config import Settings
from ai_inspector.service import InspectorService, Principal
from ai_inspector.storage import canonical_json


class CaptureModel:
    analysis_origin = 'test'

    def complete(self, messages, tools):
        prompt = messages[0]['content']
        if 'AI_INSPECTOR_SCOPE' in prompt:
            text = json.loads(messages[-1]['content'])['new_request']
            content = json.dumps(dict(status='in_scope', intent='capture', product_request=text, language='en'))
        elif 'AI_INSPECTOR_REPLY_REVIEW' in prompt:
            content = '{"verdict":"approved"}'
        elif messages[-1]['role'] != 'tool':
            return {'role': 'assistant', 'content': None, 'tool_calls': [
                {'id': 'capture', 'type': 'function', 'function': {
                    'name': 'session_create', 'arguments': '{"review_after_geometry":true}'}}
            ]}
        else:
            content = 'The simulated capture was assigned.'
        return {'role': 'assistant', 'content': content}


class IfcRevisionCaptureTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        settings = Settings(Path(directory.name), 'test-operator', 'test-device',
                            device_kind='mujoco_go2', device_id='go2-sim')
        self.service = InspectorService(settings, model_client=CaptureModel())
        self.operator = Principal('operator', settings.project_id)
        chat, _ = self.service.agent.create_chat(self.operator, CreateChatRequest(
            schema_version='0.1', request_id=uuid4(), room_id='B01'))
        self.chat_id = chat['chat_id']
        self.original = self.upload('house.ifc', b'original reference')
        self.revised = self.upload('house-rev1.ifc', b'revised reference')
        initial = self.request(self.original)
        self.assertEqual(initial['status'], 'completed', initial)
        self.first = self.session(initial)

    def upload(self, name, content):
        key = str(uuid4())
        self.service.workspace.upload(self.operator, self.chat_id, key, name, io.BytesIO(content))
        return key

    def request(self, file_id, request_id=None):
        request = ChatMessageRequest(schema_version='0.1', request_id=request_id or uuid4(),
                                     text='Use Go2 to capture the window and inspect it.', file_ids=[file_id])
        return self.service.agent.submit(self.operator, self.chat_id, request)[0]

    def session(self, run):
        return self.service.get_session(self.operator, run['session_id'])

    def finish_first(self, review_status):
        session = self.first | {'capture_state': 'sealed', 'processing_state': 'completed'}
        with self.service.database.transaction() as db:
            self.service.capture._save_session(db, session)
            state, = self.service.geometry_review.states(db, session['session_id'], self.chat_id).values()
            state['status'] = review_status
            db.execute('UPDATE receipts SET response_body=? WHERE scope=? AND operation_id=?',
                       (canonical_json(state), 'geometry-review-state:' + session['session_id'], state['review_id']))

    def test_building_lists_robot_runs_from_sibling_chats(self):
        building_id = self.chat_id
        sibling, _ = self.service.agent.create_chat(self.operator, CreateChatRequest(
            schema_version='0.1', request_id=uuid4(), room_id='B01', building_id=building_id))
        self.chat_id = sibling['chat_id']
        second = self.session(self.request(self.revised))
        outside, _ = self.service.agent.create_chat(self.operator, CreateChatRequest(
            schema_version='0.1', request_id=uuid4(), room_id='B01', workspace_name='Other building'))
        self.chat_id = outside['chat_id']
        self.request(self.upload('other.ifc', b'other building'))
        self.service.agent.edit_chat(self.operator, sibling['chat_id'])
        inspections = self.service.workspace.robot_inspections(self.operator, building_id)
        self.assertEqual({item['session_id'] for item in inspections},
                         {self.first['session_id'], second['session_id']})

    def test_fresh_capture_pins_revision_and_preserves_first_session(self):
        self.finish_first('completed')
        previous = self.service.get_session(self.operator, self.first['session_id'])
        request_id = uuid4()
        run = self.request(self.revised, request_id)
        self.assertEqual(run['status'], 'completed', run)
        second = self.session(run)
        self.assertNotEqual(previous['inspection_id'], second['inspection_id'])
        self.assertIsNone(second['parent_session_id'])
        self.assertEqual(second['capture_state'], 'assigned')
        self.assertEqual(second['model_version'], 'upload-sha256:' + hashlib.sha256(b'revised reference').hexdigest())
        self.assertEqual(self.service.get_session(self.operator, self.first['session_id']), previous)
        self.assertEqual(self.request(self.revised, request_id)['session_id'], second['session_id'])

    def test_changed_revision_does_not_displace_active_capture_or_review(self):
        for stage in ('assigned', 'reviewing'):
            with self.subTest(stage=stage):
                if stage == 'reviewing':
                    self.finish_first('reviewing')
                run = self.request(self.revised)
                self.assertEqual(run['error']['code'], 'capture_revision_busy', run)
                self.assertEqual(run['session_id'], self.first['session_id'])
                with self.service.database.connection() as db:
                    self.assertEqual(db.execute('SELECT count(*) FROM sessions').fetchone()[0], 1)

    def test_same_model_bytes_still_reuse_active_session(self):
        alias = self.upload('same-model.ifc', b'original reference')
        run = self.request(alias)
        self.assertEqual(run['status'], 'completed', run)
        self.assertEqual(run['session_id'], self.first['session_id'])
