INSERT INTO roles (id,name,description) VALUES ('oversight','Portfolio oversight','Read-only deal, contract status, task and decision tracking across assigned companies.');
INSERT INTO role_permissions (role_id,permission_id)
SELECT 'oversight', id FROM permissions WHERE id IN ('opportunity.view','approval.view','task.view','contract.view','update.view','document.view');
