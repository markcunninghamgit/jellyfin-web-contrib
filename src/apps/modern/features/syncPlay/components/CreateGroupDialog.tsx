import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import TextField from '@mui/material/TextField';
import React, { useCallback, useState } from 'react';

import globalize from 'lib/globalize';

interface CreateGroupDialogProps {
    open: boolean
    onClose: () => void
    onCreate: (groupName: string) => void
    userName: string | null | undefined
}

const CreateGroupDialog: React.FC<CreateGroupDialogProps> = ({
    open,
    onClose,
    onCreate,
    userName
}) => {
    const defaultName = globalize.translate('SyncPlayGroupDefaultTitle', userName ?? '');
    const [ groupName, setGroupName ] = useState(defaultName);

    const onNameChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        setGroupName(e.target.value);
    }, []);

    const onOkClick = useCallback(() => {
        onCreate(groupName.trim() || defaultName);
        onClose();
    }, [ defaultName, groupName, onClose, onCreate ]);

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullWidth
            maxWidth='xs'
        >
            <DialogContent>
                <DialogContentText>
                    {globalize.translate('LabelSyncPlayGroupNameDescription')}
                </DialogContentText>
                <TextField
                    margin='dense'
                    id='sync-play-group-name'
                    label={globalize.translate('LabelSyncPlayGroupName')}
                    type='text'
                    fullWidth
                    variant='standard'
                    value={groupName}
                    onChange={onNameChange}
                />
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>
                    {globalize.translate('ButtonCancel')}
                </Button>
                <Button onClick={onOkClick}>
                    {globalize.translate('ButtonOk')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default CreateGroupDialog;
